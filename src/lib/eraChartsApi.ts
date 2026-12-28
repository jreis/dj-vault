import type { EraChartsPayload, EraShelfId } from "./eraCharts.ts"

export async function fetchEraCharts(
  shelf: EraShelfId,
  signal?: AbortSignal,
): Promise<EraChartsPayload> {
  let res: Response
  try {
    res = await fetch(`/api/era-charts?shelf=${encodeURIComponent(shelf)}`, {
      signal,
    })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new Error("Network error reaching charts")
  }

  let data: EraChartsPayload & { error?: string }
  try {
    data = (await res.json()) as EraChartsPayload & { error?: string }
  } catch {
    throw new Error("Bad response from charts")
  }

  if (!res.ok) {
    throw new Error(data.error ?? "That chart is unavailable right now.")
  }
  return {
    shelf: data.shelf,
    label: data.label,
    source: data.source,
    sourceUrl: data.sourceUrl,
    updatedAt: data.updatedAt ?? "",
    tracks: Array.isArray(data.tracks) ? data.tracks : [],
  }
}
