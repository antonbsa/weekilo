import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type Ref,
} from "react"

import {
  appendDigit,
  deleteDigit,
  digitsFromFieldValue,
  digitsFromPastedText,
  editMaskedSelection,
  formatMaskedDigits,
} from "@/lib/numeric-mask"
import { getDecimalSeparator } from "@/lib/number-format"
import { useLanguage } from "@/hooks/use-language"
import { isTouchScreen } from "@/lib/touch-screen"
import { cn } from "@/lib/utils"

type MaskedNumberInputProps = {
  "aria-describedby"?: string
  "aria-invalid"?: boolean
  className?: string
  /** Sizes the field, which the input fills. */
  containerClassName?: string
  decimals: number
  digits: string
  id: string
  inputRef?: Ref<HTMLInputElement>
  maxDigits: number
  onBlur?: () => void
  /** `isCorrection` marks an edit that neither typed at the end nor replaced the whole value. */
  onDigitsChange: (digits: string, isCorrection?: boolean) => void
}

/**
 * Controlled right-to-left numeric input: the separator places itself as digits are typed.
 * With a mouse, typing and deleting act at the caret or selection.
 * On a touch screen, typing appends at the end, and focus highlights a filled value for typing to replace, drawn by the app because iOS covers a native selection with drag handles.
 */
export function MaskedNumberInput({
  className,
  containerClassName,
  decimals,
  digits,
  inputRef,
  maxDigits,
  onBlur,
  onDigitsChange,
  ...inputProps
}: MaskedNumberInputProps) {
  const { language } = useLanguage()
  const decimalSeparator = getDecimalSeparator(language)
  const elementRef = useRef<HTMLInputElement | null>(null)
  // Holding the highlighted digits, not a flag, lets any change of the value drop the highlight.
  const [highlightedDigits, setHighlightedDigits] = useState<string | null>(
    null,
  )
  const tappedWhileFocused = useRef(false)

  if (highlightedDigits !== null && highlightedDigits !== digits) {
    setHighlightedDigits(null)
  }

  const isHighlighted = highlightedDigits === digits
  const value = formatMaskedDigits(digits, decimals, decimalSeparator)
  const inputClassName = cn(className, "text-right tabular-nums")
  const props = {
    decimalSeparator,
    decimals,
    digits,
    isHighlighted,
    maxDigits,
    onDigitsChange,
  }
  const latest = useRef(props)

  latest.current = props

  // Typing and deleting are handled before the browser edits the value, which knows nothing of the mask.
  useEffect(() => {
    const element = elementRef.current

    if (!element) {
      return
    }

    function editAtSelection(event: InputEvent) {
      const isDelete = event.inputType.startsWith("delete")

      if (!isDelete && !(event.inputType === "insertText" && event.data)) {
        return
      }

      event.preventDefault()

      const current = latest.current
      const start = element!.selectionStart ?? 0
      const end = element!.selectionEnd ?? 0
      const forward = event.inputType.endsWith("Forward")
      const edit = editMaskedSelection(
        current.digits,
        { end, start },
        isDelete ? (forward ? "forward" : "backward") : event.data!,
        current,
      )

      if (!edit) {
        return
      }

      const isCorrection =
        end < element!.value.length || (start !== end && start > 0)

      // Written here so React finds the value already shown and leaves the caret alone.
      element!.value = formatMaskedDigits(
        edit.digits,
        current.decimals,
        current.decimalSeparator,
      )
      element!.setSelectionRange(edit.caret, edit.caret)
      current.onDigitsChange(edit.digits, isCorrection)
    }

    function handleBeforeInput(event: InputEvent) {
      if (!isTouchScreen()) {
        editAtSelection(event)
        return
      }

      const current = latest.current
      const replaces =
        current.isHighlighted ||
        element!.selectionStart !== element!.selectionEnd

      if (event.inputType === "insertText" && event.data) {
        event.preventDefault()
        current.onDigitsChange(
          appendDigit(current.digits, event.data, current.maxDigits, replaces),
        )

        // Typing the digit already shown changes nothing to render, which would leave it selected for the next one to replace.
        if (/^\d$/.test(event.data)) {
          setHighlightedDigits(null)
          moveCaretToEnd()
        }
      } else if (event.inputType.startsWith("delete")) {
        event.preventDefault()
        current.onDigitsChange(deleteDigit(current.digits, replaces))
      }
    }

    element.addEventListener("beforeinput", handleBeforeInput)

    return () => element.removeEventListener("beforeinput", handleBeforeInput)
  }, [])

  function setRefs(element: HTMLInputElement | null) {
    elementRef.current = element

    if (typeof inputRef === "function") {
      inputRef(element)
    } else if (inputRef) {
      inputRef.current = element
    }
  }

  function moveCaretToEnd() {
    const element = elementRef.current

    // Typing can advance focus to the next field, and Safari focuses an input whose selection is set.
    if (element && document.activeElement === element && isTouchScreen()) {
      const end = element.value.length

      element.setSelectionRange(end, end)
    }
  }

  // On a touch screen, keep the caret at the end after every render of a focused field.
  useEffect(() => {
    moveCaretToEnd()
  }, [digits])

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault()

    const pasted = digitsFromPastedText(
      event.clipboardData.getData("text"),
      decimals,
      maxDigits,
    )

    if (pasted !== null) {
      setHighlightedDigits(null)
      onDigitsChange(pasted)
    }
  }

  return (
    <div className={cn("relative flex w-full min-w-0", containerClassName)}>
      <input
        {...inputProps}
        autoComplete="off"
        className={cn(inputClassName, isHighlighted && "caret-transparent")}
        inputMode="numeric"
        onBlur={() => {
          tappedWhileFocused.current = false
          setHighlightedDigits(null)
          onBlur?.()
        }}
        onChange={(event) =>
          onDigitsChange(
            digitsFromFieldValue(event.target.value, digits, maxDigits),
          )
        }
        onClick={() => {
          if (tappedWhileFocused.current) {
            tappedWhileFocused.current = false
            setHighlightedDigits(null)
          }

          setTimeout(moveCaretToEnd, 0)
        }}
        onFocus={() => {
          if (digits !== "" && isTouchScreen()) {
            setHighlightedDigits(digits)
          }

          setTimeout(moveCaretToEnd, 0)
        }}
        onMouseDown={(event) => {
          // A quick second tap is a double click, which selects the value and brings the drag handles back.
          if (event.detail > 1 && isTouchScreen()) {
            event.preventDefault()
          }
        }}
        onPaste={handlePaste}
        onPointerDown={(event) => {
          tappedWhileFocused.current =
            document.activeElement === event.currentTarget
        }}
        placeholder={decimals > 0 ? `0${decimalSeparator}0` : "0"}
        ref={setRefs}
        type="text"
        value={value}
      />
      {isHighlighted ? (
        // The input's classes again, so the copy of the value lands on the typed one.
        <span
          aria-hidden="true"
          className={cn(
            inputClassName,
            "pointer-events-none absolute inset-0 flex items-center justify-end border-transparent bg-transparent",
          )}
          data-slot="input-highlight"
        >
          <span
            className="content-data-value rounded-sm bg-primary/30 text-transparent"
            data-value={value}
          />
        </span>
      ) : null}
    </div>
  )
}
