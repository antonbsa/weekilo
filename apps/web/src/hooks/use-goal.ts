import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import type { GoalSaveInput } from "@contracts/goals"
import {
  deleteGoal,
  endGoal,
  getGoal,
  getGoalAtStart,
  getGoalHistory,
  saveGoal,
} from "@/api/goal"
import { queryKeys } from "@/api/query-keys"
import { useLanguage } from "@/hooks/use-language"
import { useToast } from "@/hooks/use-toast"
import { useUnits } from "@/hooks/use-units"
import { formatApiErrorMessage } from "@/lib/error-text"
import { formatGoalSaveError } from "@/lib/goal-error"

/** The current goal response, shared by every screen that reads it. */
export function useGoal() {
  return useQuery({ queryFn: getGoal, queryKey: queryKeys.goal })
}

/** The goal response with the start reference of `startDate`; disabled while `enabled` is false. */
export function useGoalAtStart(startDate: string, enabled: boolean) {
  return useQuery({
    enabled,
    placeholderData: keepPreviousData,
    queryFn: () => getGoalAtStart(startDate),
    queryKey: queryKeys.goalAtStart(startDate),
  })
}

/** Every goal version the user has had, oldest start first. */
export function useGoalHistory() {
  return useQuery({ queryFn: getGoalHistory, queryKey: queryKeys.goalHistory })
}

/** Saves the goal; stays pending until the goal queries are refreshed. Says how it ended even after the user left the screen. */
export function useSaveGoal() {
  const queryClient = useQueryClient()
  const { language, t } = useLanguage()
  const toast = useToast()
  const units = useUnits()

  return useMutation({
    mutationFn: async (input: GoalSaveInput) => {
      const goal = await saveGoal(input)

      await queryClient.invalidateQueries({ queryKey: queryKeys.goal })

      return goal
    },
    onError: (error) =>
      toast.showError(formatGoalSaveError(language, error, units)),
    onSuccess: () => toast.showSuccess(t("goal.saved")),
  })
}

/** Ends the active goal; stays pending until the goal queries are refreshed. Says how it ended even after the user left the screen. */
export function useEndGoal() {
  const queryClient = useQueryClient()
  const { language, t } = useLanguage()
  const toast = useToast()

  return useMutation({
    mutationFn: async () => {
      await endGoal()
      await queryClient.invalidateQueries({ queryKey: queryKeys.goal })
    },
    onError: (error) => toast.showError(formatApiErrorMessage(language, error)),
    onSuccess: () => toast.showSuccess(t("settings.goal.ended")),
  })
}

/** Deletes a past goal; stays pending until the goal queries are refreshed. Says how it ended even after the user left the screen. */
export function useDeleteGoal() {
  const queryClient = useQueryClient()
  const { language, t } = useLanguage()
  const toast = useToast()

  return useMutation({
    mutationFn: async (id: string) => {
      await deleteGoal(id)
      await queryClient.invalidateQueries({ queryKey: queryKeys.goal })
    },
    onError: (error) => toast.showError(formatApiErrorMessage(language, error)),
    onSuccess: () => toast.showSuccess(t("goal.delete.done")),
  })
}
