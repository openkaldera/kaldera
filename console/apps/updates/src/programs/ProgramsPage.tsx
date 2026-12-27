import { useState } from "react";
import { Link } from "react-router";
import { Boxes } from "lucide-react";
import { clsx } from "clsx";
import { useFleetStations, usePrograms, type FleetStation, type Program } from "@openkaldera/sdk";
import { Container, EmptyState, ErrorState, ListFilter, Loading, PageHeader, Pager, Table, Td, textMatches, Th, usePaged, Verdict } from "@openkaldera/ui";
import { PROGRAM_MARKS, countProgramMarks, programStations, programVersions, programsStatus, programsVerdict, type ProgramsVerdict } from "../model";
import { useUpdatesT } from "../text";
import { UploadNote } from "../UploadNote";
import { ProgramGlyph, useProgramText } from "./parts";

const verdictKey = (v: ProgramsVerdict) =>
  v.stations === 0 ? "programsVerdictUnassigned" : v.failing ? "programsVerdictFailing" : v.updating ? "programsVerdictUpdating" : v.waiting ? "programsVerdictWaiting" : "programsVerdictOk";

export function ProgramsPage() {
  const t = useUpdatesT();
  const programs = usePrograms();
  const stations = useFleetStations();
  const failed = [programs, stations].find((q) => q.isError);
  return (
    <>
      <PageHeader title={t("programsTitle")} description={t("programsDescription")} />
      {programs.isPending || stations.isPending ? (
        <Loading />
      ) : failed ? (
        <ErrorState error={failed.error} onRetry={() => failed.refetch()} />
      ) : (
        <ProgramList programs={programs.data ?? []} stations={stations.data ?? []} />
      )}
    </>
  );
}

function ProgramList({ programs, stations }: { programs: Program[]; stations: FleetStation[] }) {
  const t = useUpdatesT();
  const pt = useProgramText();
  const [query, setQuery] = useState("");
  const list = programs
    .map((p) => ({ p, latest: programVersions(p)[0], counts: countProgramMarks(programStations(p, stations)) }))
    .sort((a, b) => Number(b.counts.failing > 0) - Number(a.counts.failing > 0) || a.p.id.localeCompare(b.p.id));
  const { rows, pager } = usePaged(list.filter((x) => textMatches(query, `${x.p.id} ${x.latest?.command.join(" ") ?? ""}`)), query);
  if (programs.length === 0) return <EmptyState icon={Boxes} title={t("noPrograms")} description={t("programUploadBody")} />;
  const v = programsVerdict(programs, stations);
  return (
    <>
      <Verdict status={programsStatus(v)}>{t(verdictKey(v), { programs: v.programs, stations: v.stations, failing: v.failing, updating: v.updating, waiting: v.waiting })}</Verdict>
      <Container flush className="overflow-hidden" actions={programs.length > 12 ? <ListFilter count={programs.length} value={query} onChange={setQuery} /> : undefined}>
        <Table label={t("programsList")}>
          <thead>
            <tr>
              <Th>{t("colProgram")}</Th>
              <Th>{t("colNewest")}</Th>
              <Th>{t("stationPlatform")}</Th>
              <Th>{t("programStationsTitle")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, latest, counts }) => (
              <tr key={p.id}>
                <Td className="max-w-xs">
                  <Link to={`/updates/programs/${encodeURIComponent(p.id)}`} className="font-mono font-medium text-link hover:underline">
                    {p.id}
                  </Link>
                  {latest && latest.command.length > 0 && (
                    <code title={latest.command.join(" ")} className="block truncate font-mono text-xs text-fg-muted">
                      {latest.command.join(" ")}
                    </code>
                  )}
                </Td>
                <Td mono>{latest ? latest.version : t("noReleasesShort")}</Td>
                <Td mono className="text-fg-muted">{latest ? latest.platforms.map(pt.platform).join(", ") : "—"}</Td>
                <Td>
                  {p.stations.length === 0 ? (
                    <span className="text-fg-muted">{t("programNoStations")}</span>
                  ) : (
                    <ul aria-label={t("programStationsOf", { program: p.id })} className="flex flex-wrap gap-x-4 gap-y-1">
                      {PROGRAM_MARKS.filter((m) => counts[m] > 0).map((m) => (
                        <li key={m} className={clsx("inline-flex items-center gap-1.5", m === "failing" && "font-medium text-bad")}>
                          <ProgramGlyph mark={m} />
                          {t("markCount", { count: counts[m], state: t(`pmark_${m}`) })}
                        </li>
                      ))}
                    </ul>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        {programs.length > 25 && <Pager {...pager} noun={t("programsNoun")} />}
      </Container>
      <UploadNote title={t("programUploadTitle")} body={t("programUploadBody")} />
    </>
  );
}
