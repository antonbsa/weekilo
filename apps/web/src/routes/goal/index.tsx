import {
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react"
import { Link, useLocation } from "react-router"
import { useUnits } from "@/hooks/use-units"
import { useLanguage } from "@/hooks/use-language"
import { ArrowRight } from "@phosphor-icons/react/dist/csr/ArrowRight"
import { CaretDown } from "@phosphor-icons/react/dist/csr/CaretDown"
import { Equals } from "@phosphor-icons/react/dist/csr/Equals"
import { TrendDown } from "@phosphor-icons/react/dist/csr/TrendDown"
import { TrendUp } from "@phosphor-icons/react/dist/csr/TrendUp"

import { Card } from "@/components/ui/card"
import {
  FieldDescription,
  FieldError,
  FieldHeading,
  FieldLabel,
  FieldRow,
} from "@/components/ui/field"
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control"
import { cn } from "@/lib/utils"

import {
  isReplacedByNewGoal,
  newGoalMinStart,
  type GoalField,
} from "@domain/goal"
import { formatLoadErrorMessage, resolveErrorText } from "@/lib/error-text"
import type {
  Goal,
  GoalIntent,
  GoalMetricValues,
  GoalStartBound,
  GoalType,
} from "@contracts/goals"
import { Button } from "@/components/busy-button"
import { LoadError } from "@/components/load-error"
import { LoadingText } from "@/components/loading-text"
import {
  useEndGoal,
  useGoal,
  useGoalAtStart,
  useSaveGoal,
} from "@/hooks/use-goal"
import { useDiscardGuard } from "@/hooks/use-discard-guard"
import { useDocumentScroll } from "@/hooks/use-document-scroll"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
import { useOnlineStatus } from "@/hooks/use-online-status"
import { useLeavePage } from "@/hooks/use-tab-navigate"
import { useUnsavedEditsFlag } from "@/hooks/use-unsaved-edits-flag"
import { formatDisplayDateFromIso, getTodayIsoDate } from "@/lib/date-format"
import { goalErrorParams } from "@/lib/goal-error"
import { goalTargetSummary } from "@/lib/goal-summary"
import {
  GOAL_PACE_OPTIONS,
  GOAL_TYPE_OPTIONS,
  earliestStart,
  emptyGoalForm,
  getGoalDraft,
  goalToForm,
  isGoalDirty,
  resolveStartReference,
  setGoalType,
  setPaceChoice,
  validateGoalForm,
  type GoalFormState,
  type GoalPaceChoice,
} from "@/routes/goal/lib/goal-draft"
import { goalField, secondaryTargets } from "@/routes/goal/lib/goal-fields"
import {
  currentValueHint,
  goalPreview,
  maintainBandHint,
} from "@/routes/goal/lib/goal-preview"
import { startReferenceLabel } from "@/routes/goal/lib/goal-labels"
import { useSettled } from "@/routes/goal/hooks/use-settled"
import { ConfirmationDialog } from "@/components/confirmation-dialog"
import {
  CalendarSheet,
  type CalendarRange,
} from "@/components/date-picker-sheet"
import { NumberField } from "@/components/number-field"
import { Reveal } from "@/components/reveal"
import { ScreenFooter } from "@/components/screen-footer"
import { screenEnterClass } from "@/components/shell/screen-enter-class"
import { ScreenHeader } from "@/components/screen-header"
import { WideHeader } from "@/components/wide-header"
import { GoalChart } from "@/routes/goal/components/goal-chart"
import { WeightAmount } from "@/routes/goal/components/weight-amount"
import { useFocusOnMount } from "@/hooks/use-focus-on-mount"
import { SectionTitle } from "@/components/section-title"

const SETTINGS_PATH = "/settings"
/** How long the form rests before the chart follows it: a pace of "0.50" passes through "0.05", ten times as long. */
const SETTLE_MS = 350

const GOAL_TYPE_ICONS = {
  gain: TrendUp,
  lose: TrendDown,
  maintain: Equals,
} satisfies Record<GoalType, unknown>

/** The input each validation field focuses on a failed save. */
const FIELD_INPUT_ID: Partial<Record<GoalField, string>> = {
  deadline: "goal-deadline",
  startDate: "goal-start-date",
  targetBodyFatPercentage: "goal-target-bodyFatPercentage",
  targetMusclePercentage: "goal-target-musclePercentage",
  targetWaistCm: "goal-target-waistCm",
  targetWeightKg: "goal-weight",
  toleranceKg: "goal-tolerance",
  weeklyRateKg: "goal-rate",
}

/**
 * Sets or adjusts the weight goal (ADR 0054); it loads the goal and start reference first, so the form starts from them.
 * @param startsNew opens an empty form whose save ends the active goal
 */
export function GoalFormScreen({ startsNew = false }: { startsNew?: boolean }) {
  const leavePage = useLeavePage()
  const { language, t } = useLanguage()
  const goalQuery = useGoal()

  useDocumentScroll()
  // The two forms swap within one document, which would keep the scroll of the one left
  useLayoutEffect(() => {
    // In a block: newer Chrome returns a promise, which React would call as the cleanup
    window.scrollTo(0, 0)
  }, [])

  if (goalQuery.isSuccess) {
    return (
      <GoalEditor
        goal={goalQuery.data.goal}
        minStart={goalQuery.data.minStart}
        startReference={goalQuery.data.startReference}
        startsNew={startsNew}
      />
    )
  }

  return (
    <GoalPage
      onCancel={() => leavePage(SETTINGS_PATH)}
      title={t("settings.goal.section")}
    >
      {goalQuery.isError ? (
        <LoadError
          message={formatLoadErrorMessage(language, goalQuery.error)}
          onRetry={() => goalQuery.refetch()}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          <LoadingText>{t("common.loading")}</LoadingText>
        </p>
      )}
    </GoalPage>
  )
}

function GoalEditor({
  goal: loadedGoal,
  minStart: loadedMinStart,
  startReference: todayReference,
  startsNew,
}: {
  goal: Goal | null
  minStart: GoalStartBound | null
  /** Today's values, which the hints call current; the checks use the start date's. */
  startReference: GoalMetricValues
  startsNew: boolean
}) {
  const { language, t } = useLanguage()
  const isWide = useIsWideScreen()
  const units = useUnits()
  const leavePage = useLeavePage()
  const location = useLocation()
  const today = getTodayIsoDate()
  // Fixed on open, so a goal arriving later can't turn this form's save into an overwrite of it
  const [opensAdjusting] = useState(!startsNew && loadedGoal !== null)
  const [initial] = useState<GoalFormState>(() =>
    opensAdjusting && loadedGoal
      ? goalToForm(loadedGoal, units)
      : emptyGoalForm(today),
  )
  const [state, setState] = useState(initial)
  const referenceQuery = useGoalAtStart(
    state.startDate,
    state.startDate !== today,
  )
  const saveMutation = useSaveGoal()
  const isSaving = saveMutation.isPending
  const online = useOnlineStatus()
  const endMutation = useEndGoal()
  const isEnding = endMutation.isPending
  const { isLoading: isLoadingReference, startReference } =
    resolveStartReference({
      atStart: {
        data: referenceQuery.data?.startReference,
        isFetching: referenceQuery.isFetching,
        isPlaceholderData: referenceQuery.isPlaceholderData,
      },
      startDate: state.startDate,
      today,
      todayReference,
    })
  // Held while saving, or the refreshed goal (the one just saved) shows as the one to end
  const [held, setHeld] = useState<{
    goal: Goal | null
    minStart: GoalStartBound | null
  } | null>(null)
  const { goal, minStart } = held ?? {
    goal: loadedGoal,
    minStart: loadedMinStart,
  }
  // A goal ended elsewhere meanwhile leaves nothing to adjust
  const intent: GoalIntent = opensAdjusting && goal ? "adjust" : "new"
  const adjustedGoal = intent === "adjust" ? goal : null
  const endedGoal = intent === "new" ? goal : null
  const isReplacing =
    endedGoal !== null && isReplacedByNewGoal(endedGoal, today)
  const startBound =
    intent === "new" ? newGoalMinStart(minStart, goal, today) : minStart
  const [showErrors, setShowErrors] = useState(false)
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  const [isEndOpen, setIsEndOpen] = useState(false)
  const currentWeightKg = startReference?.weightKg ?? null
  const result = validateGoalForm(
    state,
    today,
    startReference,
    startBound,
    adjustedGoal,
    units,
  )
  const errorFor = (field: GoalField) =>
    showErrors && !result.ok && result.field === field
      ? resolveErrorText(language, result.code, goalErrorParams(result, units))
          .message
      : ""
  const isDirty = isGoalDirty(state, initial)
  const isUnchangedEdit = adjustedGoal !== null && !isDirty
  const preview = goalPreview(language, state, currentWeightKg, t, units)
  const chartDraft = useMemo(
    () =>
      getGoalDraft({
        saved: adjustedGoal,
        // Saving an unchanged goal keeps its stored start, which Home reads too.
        startWeightKg: isUnchangedEdit
          ? adjustedGoal.startWeightKg
          : currentWeightKg,
        state,
        units,
      }),
    [adjustedGoal, currentWeightKg, isUnchangedEdit, state, units],
  )
  const settledDraft = useSettled(chartDraft, SETTLE_MS)

  const discardGuard = useDiscardGuard(isDirty && !isEnding)
  useUnsavedEditsFlag(isDirty)

  function leave() {
    leavePage(SETTINGS_PATH)
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()

    if (isSaving) {
      return
    }

    setShowErrors(true)

    if (!result.ok) {
      const input = document.getElementById(FIELD_INPUT_ID[result.field] ?? "")

      input?.focus()
      input?.scrollIntoView({ block: "center" })
      return
    }

    if (endedGoal) {
      setIsConfirmOpen(true)
      return
    }

    save()
  }

  function save() {
    if (!result.ok) {
      setIsConfirmOpen(false)
      return
    }

    setHeld({ goal, minStart })
    saveMutation.mutate(
      { ...result.value, intent },
      {
        onError: () => {
          setHeld(null)
          setIsConfirmOpen(false)
        },
        onSuccess: () => {
          discardGuard.release()
          leave()
        },
      },
    )
  }

  function handleConfirmEnd() {
    endMutation.mutate(undefined, {
      onError: () => setIsEndOpen(false),
      onSuccess: () => {
        discardGuard.release()
        leave()
      },
    })
  }

  const numberFieldProps = {
    inputRef: null,
    onBlur: () => undefined,
  }

  return (
    <GoalPage
      cancelDisabled={isSaving}
      onCancel={leave}
      submit={
        <Button
          busy={isSaving}
          busyLabel={t("common.saving")}
          className={isWide ? "min-w-submit" : "w-full"}
          disabled={isSaving || isUnchangedEdit || isLoadingReference}
          form="goal-form"
          type="submit"
        >
          {t("common.save")}
        </Button>
      }
      title={
        !goal
          ? t("settings.goal.set")
          : intent === "new"
            ? t("goal.title.new")
            : t("goal.title.edit")
      }
    >
      {/* The same tree at every width, so crossing the limit keeps the fields and their focus. */}
      <div className={cn(isWide && "grid grid-cols-goal items-start gap-x-4")}>
        <form id="goal-form" noValidate onSubmit={handleSubmit}>
          <fieldset
            className={cn("min-w-0", isWide && "*:first:mt-1")}
            disabled={isSaving}
          >
            {endedGoal ? (
              <p className="mb-3 text-sm text-muted-foreground">
                {t(isReplacing ? "goal.new.replaceNote" : "goal.new.endNote")}
              </p>
            ) : null}

            {isWide ? null : (
              <Card
                aria-label={t("goal.preview.label")}
                className="py-4"
                role="group"
              >
                <div className="flex items-end justify-between gap-3">
                  <WeightAmount
                    label={startReferenceLabel(
                      language,
                      state.startDate,
                      today,
                      t,
                    )}
                    unit={units.weight}
                    value={preview.current}
                  />
                  <ArrowRight
                    aria-hidden="true"
                    className="mb-1 shrink-0 text-muted-foreground"
                    size={20}
                    weight="bold"
                  />
                  <WeightAmount
                    align="end"
                    label={t("goal.preview.target")}
                    unit={units.weight}
                    value={preview.target}
                  />
                </div>
                <p className="mt-2 text-sm text-muted-foreground tabular-nums">
                  {/* A non-breaking space keeps the line's height while there is nothing to show */}
                  {preview.detail ?? " "}
                </p>
              </Card>
            )}

            <SectionTitle id="goal-type-label">
              {t("goal.type.label")}
            </SectionTitle>
            <Card className="py-3">
              <SegmentedControl
                aria-labelledby="goal-type-label"
                onValueChange={(value) =>
                  setState(
                    setGoalType(
                      state,
                      value as GoalType,
                      todayReference.weightKg,
                      units,
                    ),
                  )
                }
                value={state.type}
              >
                {GOAL_TYPE_OPTIONS.map((option) => {
                  const Icon = GOAL_TYPE_ICONS[option.value]

                  return (
                    <SegmentedControlItem
                      className="grid justify-items-center gap-1 py-2"
                      key={option.value}
                      value={option.value}
                    >
                      <Icon aria-hidden size={20} />
                      {t(option.label)}
                    </SegmentedControlItem>
                  )
                })}
              </SegmentedControl>
            </Card>

            <SectionTitle>{t("settings.fields.field.weightKg")}</SectionTitle>
            <Card>
              <NumberField
                {...numberFieldProps}
                config={goalField("weightKg", units).input}
                digits={state.weightDigits}
                error={errorFor("targetWeightKg")}
                hint={
                  maintainBandHint(
                    language,
                    state,
                    todayReference.weightKg,
                    t,
                    units,
                  ) ?? ""
                }
                id="goal-weight"
                metric="weightKg"
                onDigitsChange={(weightDigits) =>
                  setState({ ...state, weightDigits })
                }
              />
              <Reveal divided open={state.type === "maintain"}>
                <NumberField
                  {...numberFieldProps}
                  config={goalField("toleranceKg", units).input}
                  digits={state.toleranceDigits}
                  error={errorFor("toleranceKg")}
                  hint={t("goal.tolerance.hint")}
                  id="goal-tolerance"
                  onDigitsChange={(toleranceDigits) =>
                    setState({ ...state, toleranceDigits })
                  }
                />
              </Reveal>
              <Reveal divided open={state.type !== "maintain"}>
                <FieldRow className="pb-3">
                  <FieldHeading className="min-h-control justify-center">
                    <FieldLabel id="goal-pace-label">
                      {t("goal.pace.label")}
                    </FieldLabel>
                    {/* Kept while empty, so the control doesn't move when the choice changes. */}
                    <FieldDescription className="min-h-4">
                      {state.paceChoice === "none" ? t("goal.pace.hint") : null}
                    </FieldDescription>
                  </FieldHeading>
                  <SegmentedControl
                    aria-labelledby="goal-pace-label"
                    className="mt-1"
                    onValueChange={(value) =>
                      setState(setPaceChoice(state, value as GoalPaceChoice))
                    }
                    value={state.paceChoice}
                  >
                    {GOAL_PACE_OPTIONS.map((option) => (
                      <SegmentedControlItem
                        key={option.value}
                        value={option.value}
                      >
                        {t(option.label)}
                      </SegmentedControlItem>
                    ))}
                  </SegmentedControl>
                </FieldRow>
                <Reveal divided open={state.paceChoice === "deadline"}>
                  <DateField
                    error={errorFor("deadline")}
                    id="goal-deadline"
                    label={t("goal.deadline.label")}
                    onChange={(deadline) => setState({ ...state, deadline })}
                    range="future"
                    today={today}
                    value={state.deadline}
                  />
                </Reveal>
                <Reveal divided open={state.paceChoice === "rate"}>
                  <NumberField
                    {...numberFieldProps}
                    config={goalField("weeklyRateKg", units).input}
                    digits={state.rateDigits}
                    error={errorFor("weeklyRateKg")}
                    hint={t("goal.rate.hint", { unit: units.weight })}
                    id="goal-rate"
                    onDigitsChange={(rateDigits) =>
                      setState({ ...state, rateDigits })
                    }
                  />
                </Reveal>
              </Reveal>
            </Card>

            <Card className="mt-3">
              <DateField
                error={errorFor("startDate")}
                id="goal-start-date"
                label={t("goal.start.label")}
                minDate={earliestStart(startBound, adjustedGoal)}
                onChange={(startDate) => setState({ ...state, startDate })}
                range="past"
                today={today}
                value={state.startDate}
              />
            </Card>

            <SectionTitle note={t("goal.others.hint")}>
              {t("goal.others.title")}
            </SectionTitle>
            <Card>
              {secondaryTargets(units).map(({ field, goalField, key }) => (
                <NumberField
                  {...numberFieldProps}
                  config={field.input}
                  digits={state.secondaryDigits[key]}
                  error={errorFor(goalField)}
                  hint={currentValueHint(
                    language,
                    field,
                    todayReference[key],
                    t,
                  )}
                  id={`goal-target-${key}`}
                  key={key}
                  metric={key}
                  onDigitsChange={(digits) =>
                    setState({
                      ...state,
                      secondaryDigits: {
                        ...state.secondaryDigits,
                        [key]: digits,
                      },
                    })
                  }
                />
              ))}
            </Card>

            {adjustedGoal ? (
              <div
                className={cn(
                  "mt-4 flex flex-col",
                  isWide ? "-ml-1 items-start" : "items-center",
                )}
              >
                <Button asChild variant="plain">
                  {/* Replaced, so leaving the new form returns where this one would */}
                  <Link replace state={location.state} to="/goal/new">
                    {t("goal.new.link")}
                  </Link>
                </Button>
                <Button
                  disabled={!online}
                  onClick={() => setIsEndOpen(true)}
                  type="button"
                  variant="plain-danger"
                >
                  {t("settings.goal.end")}
                </Button>
              </div>
            ) : null}
          </fieldset>
        </form>
        {isWide ? (
          <div className="sticky top-below-header *:first:mt-1">
            <SectionTitle>{t("goal.preview.label")}</SectionTitle>
            <GoalChart
              currentWeightKg={todayReference.weightKg}
              draft={settledDraft}
              today={today}
            />
          </div>
        ) : null}
      </div>

      <ConfirmationDialog
        cancelLabel={t("common.keepEditing")}
        confirmLabel={t("common.discard")}
        description={t("goal.discard.description")}
        title={t("common.discardTitle")}
        {...discardGuard.dialogProps}
      />
      <ConfirmationDialog
        cancelLabel={t("common.cancel")}
        confirmLabel={t("goal.new.confirm")}
        confirmingLabel={t("common.saving")}
        description={
          endedGoal
            ? t(
                isReplacing ? "goal.new.confirmReplace" : "goal.new.confirmEnd",
                { goal: goalTargetSummary(language, endedGoal, t, units) },
              )
            : undefined
        }
        isConfirming={isSaving}
        onConfirm={save}
        onOpenChange={(open) => !isSaving && setIsConfirmOpen(open)}
        open={isConfirmOpen}
        title={t("goal.new.confirmTitle")}
      />
      <ConfirmationDialog
        cancelLabel={t("common.cancel")}
        confirmLabel={t("settings.goal.endConfirm")}
        confirmingLabel={t("settings.goal.ending")}
        description={t("settings.goal.endDescription")}
        isConfirming={isEnding}
        onConfirm={handleConfirmEnd}
        onOpenChange={(open) => !isEnding && setIsEndOpen(open)}
        open={isEndOpen}
        title={t("settings.goal.endTitle")}
      />
    </GoalPage>
  )
}

/** The page's frame: Cancel, the title and the submit button in a header and a footer, or in one row on wide screens. */
function GoalPage({
  cancelDisabled = false,
  children,
  onCancel,
  submit,
  title,
}: {
  cancelDisabled?: boolean
  children: ReactNode
  onCancel: () => void
  submit?: ReactNode
  title: string
}) {
  const { t } = useLanguage()
  const isWide = useIsWideScreen()
  const titleRef = useFocusOnMount<HTMLHeadingElement>()
  const cancel = (
    <Button
      disabled={cancelDisabled}
      onClick={onCancel}
      type="button"
      variant="plain"
    >
      {t("common.cancel")}
    </Button>
  )
  const heading = (
    <h1
      className={cn(
        "outline-none",
        isWide && "text-3xl font-bold tracking-tight",
      )}
      ref={titleRef}
      tabIndex={-1}
    >
      {title}
    </h1>
  )

  return (
    <>
      {isWide ? (
        <WideHeader cancel={cancel} submit={submit} title={heading} />
      ) : (
        <ScreenHeader cancel={cancel} sticky title={heading} />
      )}
      <main
        className={cn(
          "px-gutter",
          isWide ? "pb-6" : "pt-4 pb-clear-footer",
          screenEnterClass,
        )}
      >
        {children}
      </main>
      {isWide || !submit ? null : <ScreenFooter>{submit}</ScreenFooter>}
    </>
  )
}

/** A date as a row like the number fields, whose value opens the same bottom-sheet calendar as Entry: future days for a deadline, up to today (and from `minDate`) for a start. */
function DateField({
  error,
  id,
  label,
  minDate = null,
  onChange,
  range,
  today,
  value,
}: {
  error: string
  id: string
  label: string
  minDate?: string | null
  onChange: (date: string) => void
  range: CalendarRange
  today: string
  value: string
}) {
  const { language, t } = useLanguage()
  const display = value ? formatDisplayDateFromIso(language, value) : null

  return (
    <FieldRow>
      <div className="flex min-h-control items-center justify-between gap-3">
        <FieldHeading>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          {error ? (
            <FieldError className="min-h-0 text-xs" id={`${id}-error`}>
              {error}
            </FieldError>
          ) : null}
        </FieldHeading>
        <CalendarSheet
          date={value || null}
          minDate={minDate}
          onSelect={onChange}
          range={range}
          today={today}
          trigger={
            // eslint-disable-next-line no-restricted-syntax -- Goal's date field is a form value in a card row, not an action
            <button
              aria-describedby={error ? `${id}-error` : undefined}
              aria-haspopup="dialog"
              aria-label={t("goal.date.openLabel", {
                label,
                value: display ?? t("goal.date.notChosen"),
              })}
              className="inline-flex h-control shrink-0 items-center gap-2 rounded-md border border-transparent bg-muted px-3 text-base tabular-nums transition-colors outline-none not-focus-visible:not-data-invalid:hover:border-muted-foreground/40 active:bg-border focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-invalid:border-destructive data-invalid:ring-3 data-invalid:ring-destructive/20"
              // aria-invalid isn't valid on a button, so the error is announced through aria-describedby
              data-invalid={error ? "" : undefined}
              id={id}
              type="button"
            >
              {display ?? (
                <span className="text-muted-foreground">
                  {t("goal.date.choose")}
                </span>
              )}
              <CaretDown
                aria-hidden="true"
                className="text-muted-foreground"
                size={16}
                weight="bold"
              />
            </button>
          }
        />
      </div>
    </FieldRow>
  )
}
