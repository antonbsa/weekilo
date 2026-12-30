import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

/** Shared by Dialog, AlertDialog and Sheet, so every modal layer has one overlay, title and description style (ADR 0051). */
export const modalOverlayClass =
  "fixed inset-0 z-50 bg-overlay duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
/** Darkens the page at the pace of the sheet sliding over it. */
export const sheetOverlayClass = cn(modalOverlayClass, "duration-200")
export const modalTitleClass = "text-xl font-semibold text-foreground"
export const modalDescriptionClass = "text-sm text-muted-foreground"
/** Actions stack full width with the safe one first, or sit in a row on the right on wide screens; a caller only supplies the buttons in that order. */
export const modalFooterClass =
  "flex flex-col gap-2 pt-2 wide:flex-row wide:justify-end [&>*]:w-full wide:[&>*]:w-auto"
/** On wide screens, scrolls what is between the title and the actions; the padding keeps focus rings from being clipped. */
export const modalBodyClass =
  "wide:-mx-6 wide:-my-1 wide:min-h-0 wide:overflow-y-auto wide:px-6 wide:py-1"
export const modalHeaderClass = "flex flex-col gap-2"
export const dialogContentClass =
  "fixed inset-x-4 top-1/2 z-50 mx-auto grid max-h-5/6 max-w-dialog -translate-y-1/2 gap-4 overflow-y-auto rounded-xl border border-border bg-popover p-6 text-sm text-popover-foreground duration-100 outline-none wide:flex wide:max-w-dialog-wide wide:flex-col data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

/** A dialog for reading, the wider of the two widths on wide screens. */
function DialogContent({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal data-slot="dialog-portal">
      <DialogPrimitive.Overlay
        className={modalOverlayClass}
        data-slot="dialog-overlay"
      />
      <DialogPrimitive.Content
        className={cn(
          dialogContentClass,
          "wide:max-w-dialog-reading",
          className,
        )}
        data-slot="dialog-content"
        {...props}
      />
    </DialogPrimitive.Portal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(modalHeaderClass, className)}
      data-slot="dialog-header"
      {...props}
    />
  )
}

function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(modalBodyClass, className)}
      data-slot="dialog-body"
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(modalFooterClass, className)}
      data-slot="dialog-footer"
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn(modalTitleClass, className)}
      data-slot="dialog-title"
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn(modalDescriptionClass, className)}
      data-slot="dialog-description"
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
}
