#!/usr/bin/env bash
# Backs up, loses and restores PostgreSQL in a kind cluster of its own, with the manifests in deploy/data/postgres:
# first to the last WAL, then to just before a bad write.
set -euo pipefail
cd "$(dirname "$0")/../.."
CERT_MANAGER="${CERT_MANAGER:-v1.22.0}"
CNPG="${CNPG:-1.31.0}"
PLUGIN="${PLUGIN:-v0.16.0}"
name="kaldera-pg-drill-$$"
work="$(mktemp -d)"
export KUBECONFIG="$work/kubeconfig"
cleanup() {
  kind delete cluster --name "$name" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
k() { kubectl -n kaldera-data "$@"; }
fail() {
  echo "FAIL: $*" >&2
  k get cluster,backup,pods >&2 || true
  k get events --sort-by=.lastTimestamp 2> /dev/null | tail -15 >&2 || true
  k get cluster kaldera-pg -o jsonpath='{.status.phase}: {.status.phaseReason}{"\n"}' >&2 || true
  kubectl -n cnpg-system logs deploy/barman-cloud --tail=15 >&2 || true
  exit 1
}
retry() { # seconds, what, command...
  local until=$((SECONDS + $1)) what="$2"; shift 2
  until "$@" > /dev/null 2>&1; do [ "$SECONDS" -lt "$until" ] || fail "$what"; sleep 3; done
}
sql() { # database, statement
  k exec "$(k get pod -l cnpg.io/cluster=kaldera-pg,cnpg.io/instanceRole=primary -o name)" -c postgres -- \
    psql -U postgres -d "$1" -v ON_ERROR_STOP=1 -qtAc "$2"
}
rows() { sql events "select string_agg(note, ',' order by id) from drill"; }
archived() { [ "$(sql events "select coalesce(last_archived_wal collate \"C\" >= '$1', false) from pg_stat_archiver")" = t ]; }
archive() {
  local wal
  wal="$(sql events "select pg_walfile_name(pg_current_wal_lsn())")"
  sql events "select pg_switch_wal()" > /dev/null
  retry 180 "WAL $wal was not archived" archived "$wal"
}
base_backup() { # name
  k create -f - > /dev/null << YAML
apiVersion: postgresql.cnpg.io/v1
kind: Backup
metadata: { name: $1 }
spec:
  method: plugin
  pluginConfiguration: { name: barman-cloud.cloudnative-pg.io }
  cluster: { name: kaldera-pg }
YAML
  k wait --for=jsonpath='{.status.phase}'=completed "backup/$1" --timeout=300s > /dev/null || fail "base backup $1"
}
start() {
  kubectl kustomize "$work/site" > "$work/site.yaml"
  retry 120 "the manifests were not accepted" kubectl apply --server-side -f "$work/site.yaml"
  k wait --for=condition=Ready cluster/kaldera-pg --timeout=900s > /dev/null || fail "PostgreSQL did not start"
}
lose() {
  k delete cluster kaldera-pg --timeout=180s > /dev/null
  retry 180 "the old volumes are still there" sh -c \
    '[ -z "$(kubectl -n kaldera-data get pvc -l cnpg.io/cluster=kaldera-pg -o name)" ]'
}
expect() { # what, wanted, got
  [ "$2" = "$3" ] || fail "$1: expected '$2', got '$3'"
  echo "ok: $1"
}

kind create cluster --name "$name" --wait 180s
kubectl apply -f "https://github.com/cert-manager/cert-manager/releases/download/$CERT_MANAGER/cert-manager.yaml" > /dev/null
kubectl apply --server-side \
  -f "https://github.com/cloudnative-pg/cloudnative-pg/releases/download/v$CNPG/cnpg-$CNPG.yaml" > /dev/null
kubectl -n cert-manager wait --for=condition=Available deployment --all --timeout=600s > /dev/null
retry 120 "the Barman Cloud plugin was not accepted" kubectl apply --server-side \
  -f "https://github.com/cloudnative-pg/plugin-barman-cloud/releases/download/$PLUGIN/manifest.yaml"
kubectl -n cnpg-system wait --for=condition=Available deployment --all --timeout=600s > /dev/null

mkdir "$work/site"
cp -R deploy/data/postgres "$work/site/"
kubectl apply -f deploy/data/namespace.yaml > /dev/null
k create configmap s3 --from-file=s3.json=deploy/local/config/seaweedfs-s3.json > /dev/null
k create secret generic pg-backup-s3 --from-literal=access-key=kaldera-dev --from-literal=secret-key=kaldera-dev-secret > /dev/null
for role in $(grep -o 'pg-role-[a-z]*' deploy/data/postgres/cluster.yaml | sort -u); do
  k create secret generic "$role" --type=kubernetes.io/basic-auth \
    --from-literal=username="${role#pg-role-}" --from-literal=password=drill > /dev/null
done
k apply -f - > /dev/null << 'YAML'
apiVersion: v1
kind: Pod
metadata: { name: s3, labels: { app: s3 } }
spec:
  containers:
    - name: s3
      image: chrislusf/seaweedfs:latest
      args: [server, -dir=/data, -s3, -s3.port=8333, -s3.config=/etc/seaweedfs/s3.json, -volume.max=0, -master.volumeSizeLimitMB=64]
      volumeMounts: [{ name: config, mountPath: /etc/seaweedfs }]
  volumes: [{ name: config, configMap: { name: s3 } }]
---
apiVersion: v1
kind: Service
metadata: { name: s3 }
spec: { selector: { app: s3 }, ports: [{ port: 8333 }] }
YAML
k wait --for=condition=Ready pod/s3 --timeout=600s > /dev/null
retry 120 "the bucket was not created" k exec s3 -- sh -c \
  'echo "s3.bucket.create -name kaldera-pg-backup" | weed shell > /dev/null; echo s3.bucket.list | weed shell | grep -q kaldera-pg-backup'

# One small instance, local disks and the test store; everything else is as deployed.
site() { # extra line
  cat > "$work/site/kustomization.yaml" << YAML
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources: [postgres/cluster.yaml]
$1
patches:
  - target: { group: postgresql.cnpg.io, kind: Cluster }
    patch: |-
      - { op: replace, path: /spec/instances, value: 1 }
      - { op: replace, path: /spec/minSyncReplicas, value: 0 }
      - { op: replace, path: /spec/maxSyncReplicas, value: 0 }
      - { op: replace, path: /spec/enablePDB, value: false }
      - { op: replace, path: /spec/monitoring/enablePodMonitor, value: false }
      - { op: replace, path: /spec/postgresql/parameters/shared_buffers, value: 64MB }
      - { op: replace, path: /spec/resources, value: { requests: { cpu: 100m, memory: 256Mi }, limits: { memory: 1Gi } } }
      - { op: replace, path: /spec/storage, value: { size: 2Gi } }
      - { op: replace, path: /spec/walStorage, value: { size: 2Gi } }
  - target: { kind: ObjectStore }
    patch: |-
      - { op: replace, path: /spec/configuration/endpointURL, value: "http://s3.kaldera-data.svc:8333" }
      - { op: remove, path: /spec/configuration/endpointCA }
      - { op: add, path: /spec/configuration/data/immediateCheckpoint, value: true }
YAML
}
site ""
start
k wait --for=jsonpath='{.status.applied}'=true database --all --timeout=300s > /dev/null || fail "the databases were not created"
databases="$(sql postgres "select string_agg(datname, ',' order by datname) from pg_database")"
sql events "create table drill (id serial primary key, note text); alter table drill owner to events;
  insert into drill (note) values ('in the base backup')"
base_backup first
sql events "insert into drill (note) values ('in the WAL')"
archive

lose
site "components: [postgres/restore]"
start
expect "restored to the last WAL" "in the base backup,in the WAL" "$(rows)"
expect "every database is back" "$databases" "$(sql postgres "select string_agg(datname, ',' order by datname) from pg_database")"
expect "a service signs in with its password" 2 "$(k exec kaldera-pg-1 -c postgres -- \
  psql "host=127.0.0.1 dbname=events user=events password=drill" -tAc "select count(*) from drill")"

base_backup second
sql events "insert into drill (note) values ('after the restore')"
sleep 2
target="$(sql events "select to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') || '+00'")"
sleep 2
sql events "delete from drill"
archive

lose
restore="$work/site/postgres/restore/kustomization.yaml"
sed -i.bak -e 's/serverName: kaldera-pg /serverName: kaldera-pg-2 /' -e 's/value: kaldera-pg-2$/value: kaldera-pg-3/' \
  -e "s/# recoveryTarget: .*/recoveryTarget: { targetTime: \"$target\" }/" "$restore"
for line in 'serverName: kaldera-pg-2 ' 'value: kaldera-pg-3' "  recoveryTarget: { targetTime: \"$target\" }"; do
  grep -qF -- "$line" "$restore" || fail "the restore component has changed: no '$line'"
done
start
expect "restored to before the bad write" "in the base backup,in the WAL,after the restore" "$(rows)"
archive
echo "ok: the restored cluster archives its WAL"
echo "PostgreSQL backup drill ok"
