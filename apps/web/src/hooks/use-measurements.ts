import {
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import { useLanguage } from "@/hooks/use-language"
import { useToast } from "@/hooks/use-toast"
import { useCallback, useEffect, useMemo } from "react"

import { formatApiErrorMessage, formatLoadErrorMessage } from "@/lib/error-text"
import { getWeeklyDashboard } from "@/api/dashboard"
import { getHistoryWeeks } from "@/api/history"
import {
  exportMeasurementsCsv,
  getMeasurementByDate,
  importMeasurementsCsv,
  listMeasurements,
  previewMeasurementsCsv,
} from "@/api/measurements"
import { isNetworkError } from "@/api/client"
import { useOutboxEntries, useOutboxEntry } from "@/hooks/use-outbox"
import { useSessionUser } from "@/hooks/use-session-user"
import {
  overlayLookup,
  overlayPreviousRecord,
  overlayRecentRecords,
  overlayRecordedDays,
  overlayTrendPoints,
  type PreviousRecord,
} from "@/lib/outbox-overlay"
import {
  deleteMeasurementOfDate,
  saveMeasurementOfDate,
} from "@/api/measurement-writes"
import { lastWaistBefore, type LastWaist } from "@/lib/last-waist"
import { invalidateMeasurementData, queryKeys } from "@/api/query-keys"
import { getTrends } from "@/api/trends"
import {
  formatDayMonth,
  getMonthRange,
  isPastOrTodayIsoDate,
  parseIsoDate,
} from "@/lib/date-format"
import { addDays } from "@domain/date"
import type { HistoryWeeksPage } from "@contracts/history"
import type { TrendsResponse } from "@contracts/trends"
import type {
  ListedMeasurement,
  Measurement,
  MeasurementInput,
} from "@contracts/measurements"

// The list endpoint caps `limit` at 100, which covers any month.
const MONTH_LIMIT = 100

/** Query for the set of ISO dates with a record in the month starting at `monthStart` ("YYYY-MM-01"). */
export function recordedDaysQuery(monthStart: string) {
  return {
    queryFn: async () => {
      const { from, to } = getMonthRange(parseIsoDate(monthStart))
      const items = await listMeasurements({ from, limit: MONTH_LIMIT, to })

      // An array, not a Set: the query is stored on the device as JSON.
      return items.map((item) => item.date)
    },
    queryKey: queryKeys.measurementsOfMonth(monthStart),
  }
}

/** Days with a record in the given month, pending changes included; empty when disabled, and only the pending saves while loading or when the lookup fails. */
export function useRecordedDays(
  monthStart: string,
  enabled = true,
): ReadonlySet<string> {
  const { data } = useQuery({ ...recordedDaysQuery(monthStart), enabled })
  const entries = useOutboxEntries()

  return useMemo(
    () =>
      enabled
        ? overlayRecordedDays(
            data ?? [],
            entries,
            getMonthRange(parseIsoDate(monthStart)),
          )
        : EMPTY_SET,
    [data, enabled, entries, monthStart],
  )
}

const EMPTY_SET: ReadonlySet<string> = new Set()

const NO_PREVIOUS: ListedMeasurement[] = []

export type RegistrationData = {
  date: string
  /** The user's height, sent only with an existing record (edit mode); null while unset. */
  heightCm: number | null
  measurement: Measurement | null
  /** True when offline with nothing cached for the date: the form opens blank, though a record may exist on the server. */
  mayAlreadyExist: boolean
  /** Latest record before `date`, pending changes included, used only for the "anterior" hints. */
  previous: PreviousRecord | null
}

// Keeps prefetched neighbours from being refetched on every effect run.
const PREFETCH_STALE_MS = 60_000

export function lookupQuery(date: string) {
  return {
    queryFn: () => getMeasurementByDate(date),
    queryKey: queryKeys.measurementByDate(date),
  }
}

export function previousQuery(date: string) {
  return {
    queryFn: () => listMeasurements({ limit: 1, to: addDays(date, -1) }),
    queryKey: queryKeys.previousMeasurement(date),
  }
}

/**
 * Looks up the record for `date` and the one before it, and prefetches the
 * adjacent days so the date arrows are instant. `data` and `error` are null
 * while `date` has nothing cached, so the screen never shows another date's values.
 */
export function useRegistrationData(date: string): {
  data: RegistrationData | null
  error: string | null
  reload: () => void
} {
  const queryClient = useQueryClient()
  const { language } = useLanguage()
  const lookup = useQuery(lookupQuery(date))
  const previous = useQuery(previousQuery(date))
  const entries = useOutboxEntries()
  const entry = useOutboxEntry(date)
  const sessionHeightCm = useSessionUser().data?.heightCm ?? null
  // Offline with nothing cached the form opens blank instead of failing; a record may exist, which the sync catches as a conflict.
  const isOfflineUncached =
    lookup.data === undefined && lookup.isError && isNetworkError(lookup.error)
  const lookupData = isOfflineUncached ? null : lookup.data
  // The hint is optional, so a failed lookup must not block the form.
  const previousItems =
    previous.data ?? (previous.isError ? NO_PREVIOUS : undefined)
  // The previous query holds one record, so the stored history stands in when that one is to be deleted or never loaded.
  const needsHistory =
    previousItems === NO_PREVIOUS ||
    entries.some(
      (item) =>
        item.op === "delete" &&
        item.status === "pending" &&
        item.date === previousItems?.[0]?.date,
    )
  const history = useQuery({
    enabled: needsHistory,
    queryFn: getTrends,
    queryKey: queryKeys.trends,
  })
  const previousRecords =
    (needsHistory ? history.data?.points : undefined) ?? previousItems
  const previousRecord = useMemo(
    () => overlayPreviousRecord(previousRecords ?? [], entries, date),
    [date, entries, previousRecords],
  )

  // Stable while the query data is unchanged: the screen resets the form when this reference changes.
  const data = useMemo<RegistrationData | null>(() => {
    if (lookupData === undefined || previousItems === undefined) {
      return null
    }

    const shown = overlayLookup(entry, lookupData, sessionHeightCm)

    return {
      date,
      heightCm: shown?.heightCm ?? null,
      mayAlreadyExist: isOfflineUncached,
      measurement: shown?.item ?? null,
      previous: previousRecord,
    }
  }, [
    date,
    entry,
    isOfflineUncached,
    lookupData,
    previousItems,
    previousRecord,
    sessionHeightCm,
  ])

  const refetchLookup = lookup.refetch

  // Back online, a form that opened blank for lack of a cache looks the record up.
  useEffect(() => {
    if (!isOfflineUncached) {
      return
    }

    const retry = () => {
      refetchLookup()
    }

    window.addEventListener("online", retry)

    return () => window.removeEventListener("online", retry)
  }, [isOfflineUncached, refetchLookup])
  const isReady = data !== null

  useEffect(() => {
    if (!isReady) {
      return
    }

    const neighbours = [addDays(date, -1), addDays(date, 1)].filter(
      (neighbour) => isPastOrTodayIsoDate(neighbour),
    )

    for (const neighbour of neighbours) {
      queryClient.prefetchQuery({
        ...lookupQuery(neighbour),
        staleTime: PREFETCH_STALE_MS,
      })
      queryClient.prefetchQuery({
        ...previousQuery(neighbour),
        staleTime: PREFETCH_STALE_MS,
      })
    }

    // So the calendar sheet opens with its marks already loaded.
    queryClient.prefetchQuery({
      ...recordedDaysQuery(getMonthRange(parseIsoDate(date)).from),
      staleTime: PREFETCH_STALE_MS,
    })
  }, [date, isReady, queryClient])

  function reload() {
    lookup.refetch()
    previous.refetch()
  }

  return {
    data,
    error:
      lookupData === undefined && lookup.isError
        ? formatLoadErrorMessage(language, lookup.error)
        : null,
    reload,
  }
}

/** One record per date, so the last 7 records up to `today` hold every record of the 7-day window; an empty list means the account has no record at all. */
export function useSevenDayRecords(today: string) {
  const entries = useOutboxEntries()
  const heightCm = useSessionUser().data?.heightCm ?? null
  // Queued saves are part of the window; a new function identity is what makes the query reselect.
  const select = useCallback(
    (records: ListedMeasurement[]) =>
      overlayRecentRecords(records, entries, today, heightCm, 7),
    [entries, heightCm, today],
  )

  return useQuery({
    queryFn: () => listMeasurements({ limit: 7, to: today }),
    queryKey: queryKeys.sevenDays,
    select,
  })
}

export function useWeeklyDashboardQuery() {
  return useQuery({
    queryFn: getWeeklyDashboard,
    queryKey: queryKeys.dashboard,
  })
}

export function useHistoryWeeksQuery() {
  return useInfiniteQuery<
    HistoryWeeksPage,
    Error,
    InfiniteData<HistoryWeeksPage, string | undefined>,
    typeof queryKeys.historyWeeks,
    string | undefined
  >({
    getNextPageParam: (lastPage) => lastPage.nextBefore ?? undefined,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => getHistoryWeeks(pageParam),
    queryKey: queryKeys.historyWeeks,
  })
}

export function useTrends() {
  const entries = useOutboxEntries()
  const heightCm = useSessionUser().data?.heightCm ?? null
  const select = useCallback(
    (response: TrendsResponse) => ({
      points: overlayTrendPoints(response.points, entries, heightCm),
    }),
    [entries, heightCm],
  )

  return useQuery({ queryFn: getTrends, queryKey: queryKeys.trends, select })
}

/** The latest waist before `date`, null with none; pass `enabled` false during a write, which would otherwise wait for the whole history to reload. */
export function useLastWaist(date: string, enabled: boolean): LastWaist | null {
  const entries = useOutboxEntries()
  // Trends' query holds the whole history and is stored on the device, so every date works offline.
  const history = useQuery({
    enabled,
    queryFn: getTrends,
    queryKey: queryKeys.trends,
  })
  const previous = useQuery({ ...previousQuery(date), enabled })
  const records = history.data?.points ?? previous.data

  return useMemo(
    () => lastWaistBefore(records ?? [], entries, date),
    [date, entries, records],
  )
}

/** Saves the record of a date, or queues it when offline; resolves once Home's data is fresh. Says how it ended even after the user left the screen. */
export function useSaveMeasurement() {
  const queryClient = useQueryClient()
  const { language, t } = useLanguage()
  const toast = useToast()

  return useMutation({
    mutationFn: ({ date, input }: { date: string; input: MeasurementInput }) =>
      saveMeasurementOfDate(queryClient, date, input),
    onError: (error) => toast.showError(formatApiErrorMessage(language, error)),
    onSuccess: (result, { date }) =>
      toast.showSuccess(
        t(result === "queued" ? "entry.savedOffline" : "entry.saved", {
          date: formatDayMonth(language, date),
        }),
      ),
  })
}

/** Deletes the record of a date, or queues the delete when offline; resolves once Home's data is fresh. Says how it ended even after the user left the screen. */
export function useDeleteMeasurement() {
  const queryClient = useQueryClient()
  const { language, t } = useLanguage()
  const toast = useToast()

  return useMutation({
    mutationFn: ({ date }: { date: string }) =>
      deleteMeasurementOfDate(queryClient, date),
    onError: (error) => toast.showError(formatApiErrorMessage(language, error)),
    onSuccess: (result, { date }) =>
      toast.showSuccess(
        t(result === "queued" ? "entry.deletedOffline" : "entry.deleted", {
          date: formatDayMonth(language, date),
        }),
      ),
  })
}

/** Validates a CSV on the server without writing anything. */
export function usePreviewMeasurementsCsv() {
  return useMutation({ mutationFn: previewMeasurementsCsv })
}

/** Imports a CSV; stays pending until the measurement queries are refreshed. */
export function useImportMeasurementsCsv() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      file,
      skipInvalid,
    }: {
      file: File
      skipInvalid: boolean
    }) => {
      const result = await importMeasurementsCsv(file, { skipInvalid })

      await invalidateMeasurementData(queryClient)

      return result
    },
  })
}

const EXPORT_CSV_KEY = ["export-measurements-csv"]

/** Downloads every measurement as a CSV file, even after the user left the screen. */
export function useExportMeasurementsCsv() {
  const { language, t } = useLanguage()
  const toast = useToast()

  return useMutation({
    mutationFn: exportMeasurementsCsv,
    mutationKey: EXPORT_CSV_KEY,
    onError: (error) => toast.showError(formatApiErrorMessage(language, error)),
    onSuccess: (csvBlob) => {
      const url = URL.createObjectURL(csvBlob)
      const link = document.createElement("a")

      link.href = url
      link.download = "weekilo-measurements.csv"
      link.click()
      URL.revokeObjectURL(url)
      toast.showSuccess(t("settings.data.exported"))
    },
  })
}

/** Whether an export runs, started from any screen. */
export function useIsExportingMeasurementsCsv() {
  return useIsMutating({ mutationKey: EXPORT_CSV_KEY }) > 0
}
