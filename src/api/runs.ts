import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Run, type RunSummary } from "./client";

// A run's last report only updates on refetch, so this must stay well below SILENT_ALERT_MS (60 s) in
// RunStatusLine.tsx, or a robot that reports shows "No report".
const ACTIVE_RUN_REFETCH_MS = 10_000;

function refetchWhile<T>(isActive?: (data: T | undefined) => boolean) {
  if (!isActive) return {};
  return {
    refetchInterval: (query: { state: { data: T | undefined } }) =>
      isActive(query.state.data) ? ACTIVE_RUN_REFETCH_MS : false,
    // A hidden tab pauses the timer, so returning to it refetches at once instead of showing an old report.
    refetchOnWindowFocus: (query: { state: { data: T | undefined } }) =>
      isActive(query.state.data),
  };
}

export const missionRunsKey = (missionId: string) =>
  ["missions", missionId, "runs"] as const;
// Nested under the mission so one non-exact invalidation of ["missions"] reaches the mission,
// its run list and an open run together, with no mutation having to remember a second root.
export const runKey = (missionId: string, runId: string) =>
  ["missions", missionId, "runs", runId] as const;

export function useMissionRuns(
  missionId: string,
  isActive?: (runs: RunSummary[] | undefined) => boolean,
) {
  return useQuery({
    queryKey: missionRunsKey(missionId),
    queryFn: () => api.listMissionRuns(missionId),
    ...refetchWhile(isActive),
  });
}

export function useRun(
  missionId: string,
  runId: string | null | undefined,
  isActive?: (run: Run | undefined) => boolean,
) {
  return useQuery({
    queryKey: runKey(missionId, runId ?? ""),
    queryFn: () => api.getRun(runId!),
    enabled: !!runId,
    ...refetchWhile(isActive),
  });
}

export function useRunState(
  missionId: string,
  runId: string | null | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: [...runKey(missionId, runId ?? ""), "state"],
    queryFn: () => api.getRunState(runId!),
    enabled: !!runId && enabled,
    retry: false,
  });
}

export function useAnnotateRun(missionId: string, runId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (notes: string | null) => api.annotateRun(runId, notes),
    onSuccess: (updated: Run) => {
      qc.setQueryData(runKey(missionId, runId), updated);
      void qc.invalidateQueries({ queryKey: missionRunsKey(missionId) });
    },
  });
}

export function useDeleteRun(runId: string, missionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteRun(runId),
    // The run's own query is left to the caller to drop after it has navigated away; dropping it
    // here would make a still-mounted run page refetch a deleted run.
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: missionRunsKey(missionId) });
      void qc.invalidateQueries({
        queryKey: ["missions", missionId],
        exact: true,
      });
      void qc.invalidateQueries({ queryKey: ["missions"], exact: true });
    },
  });
}
