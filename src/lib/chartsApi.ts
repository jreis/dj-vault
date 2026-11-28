import type { ChartsPayload } from "./chartRank"

export async function fetchCharts(signal?: AbortSignal): Promise<ChartsPayload> {
  let res: Response
  try {
    res = await fetch("/api/charts", { signal })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new Error("Network error reaching charts")
  }

  let data: ChartsPayload & { error?: string }
  try {
    data = (await res.json()) as ChartsPayload & { error?: string }
  } catch {
    throw new Error("Bad response from charts")
  }

  if (!res.ok) {
    throw new Error(data.error ?? "Charts are unavailable right now.")
  }
  return {
    updatedAt: data.updatedAt ?? "",
    xEnabled: Boolean(data.xEnabled),
    tracks: Array.isArray(data.tracks) ? data.tracks : [],
  }
}
