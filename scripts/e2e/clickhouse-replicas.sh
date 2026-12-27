#!/usr/bin/env bash
# Two ClickHouse replicas and a Keeper in containers of their own: replication, a replica that lags, one that is down,
# and a backup restored to both.
set -euo pipefail
cd "$(dirname "$0")/../.."
id="kaldera-replicas-$$"
work="$(mktemp -d)"
cleanup() {
  docker rm -f -v "$id-a" "$id-b" "$id-s3" > /dev/null 2>&1 || true
  docker network rm "$id" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
free() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
wait_for() { # what, command...
  local what="$1"; shift
  for _ in $(seq 60); do "$@" > /dev/null 2>&1 && return 0; sleep 1; done
  fail "$what did not start"
}

chmod 755 "$work"
# The profile is deploy/data/clickhouse/clickhouse.yaml's.
cat > "$work/users.xml" << 'XML'
<clickhouse><profiles><default>
  <insert_deduplicate>0</insert_deduplicate>
  <lightweight_deletes_sync>1</lightweight_deletes_sync>
  <distributed_ddl_output_mode>throw_only_active</distributed_ddl_output_mode>
</default></profiles></clickhouse>
XML
# Replica a also runs the Keeper, so that only b can be stopped.
for r in a b; do
  keeper=""
  [ "$r" = b ] || keeper='<keeper_server><tcp_port>9181</tcp_port><server_id>1</server_id>
    <raft_configuration><server><id>1</id><hostname>a</hostname><port>9234</port></server></raft_configuration></keeper_server>'
  cat > "$work/$r.xml" << XML
<clickhouse>
  $keeper
  <interserver_http_host>$r</interserver_http_host>
  <zookeeper><node><host>a</host><port>9181</port></node></zookeeper>
  <distributed_ddl><path>/clickhouse/task_queue/ddl</path></distributed_ddl>
  <macros><cluster>main</cluster><shard>0</shard><replica>$r</replica></macros>
  <remote_servers><main><secret>drill</secret><shard><internal_replication>true</internal_replication>
    <replica><host>a</host><port>9000</port></replica>
    <replica><host>b</host><port>9000</port></replica>
  </shard></main></remote_servers>
</clickhouse>
XML
done

docker network create "$id" > /dev/null
docker run -d --name "$id-s3" --network "$id" --network-alias s3 -p 127.0.0.1::8333 \
  -v "$PWD/deploy/local/config/seaweedfs-s3.json:/etc/seaweedfs/s3.json:ro" chrislusf/seaweedfs:latest \
  server -dir=/data -s3 -s3.port=8333 -s3.config=/etc/seaweedfs/s3.json -volume.max=0 -master.volumeSizeLimitMB=64 > /dev/null
porta="$(free)"; portb="$(free)" # fixed, because b restarts
for r in a b; do
  port="$porta"; [ "$r" = a ] || port="$portb"
  docker run -d --name "$id-$r" --network "$id" --network-alias "$r" --hostname "$r" -p "127.0.0.1:$port:8123" --memory 1g \
    -e CLICKHOUSE_USER=kaldera -e CLICKHOUSE_PASSWORD=kaldera-dev \
    -v "$PWD/deploy/local/config/clickhouse-dev.xml:/etc/clickhouse-server/config.d/zz-dev.xml:ro" \
    -v "$work/$r.xml:/etc/clickhouse-server/config.d/zz-replica.xml:ro" \
    -v "$work/users.xml:/etc/clickhouse-server/users.d/zz-profile.xml:ro" clickhouse/clickhouse-server:25.8 > /dev/null
done
s3port="$(docker port "$id-s3" 8333 | head -1 | sed 's/.*://')"
wait_for "the object store" sh -c "docker logs $id-s3 2>&1 | grep -q 'Start Seaweed S3' && nc -z 127.0.0.1 $s3port"
for p in "$porta" "$portb"; do
  wait_for "ClickHouse with its Keeper" curl -fsS -u kaldera:kaldera-dev "http://127.0.0.1:$p/" -d "SELECT count() FROM system.zookeeper WHERE path = '/'"
done

REPLICAS_A="http://127.0.0.1:$porta" REPLICAS_B="http://127.0.0.1:$portb" REPLICAS_B_CONTAINER="$id-b" \
  BACKUP_DRILL_S3="127.0.0.1:$s3port" BACKUP_DRILL_S3_FROM_CLICKHOUSE="s3:8333" \
  go test -count=1 -run TestReplicas -v ./platform/internal/backup
echo "ClickHouse replicas ok"
