"use client";

import * as React from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type FormSelectOption = { value: string; label: string; disabled?: boolean };
type FormSelectProps = Omit<React.ComponentProps<"select">, "children" | "multiple" | "size" | "value" | "defaultValue" | "ref"> & {
  options: FormSelectOption[];
  value?: string | number;
  defaultValue?: string | number;
};

/** Match native single-select defaults, including retained disabled owners. */
export function initialSelectValue(options: FormSelectOption[], supplied?: string | number): string {
  const requested = supplied === undefined ? undefined : String(supplied);
  return options.find(option => option.value === requested)?.value
    ?? options.find(option => !option.disabled)?.value ?? "";
}

/** A styled picker with a canonical native field for FormData and recovery. */
export function FormSelect({ options, value, defaultValue, className, id, disabled,
  onChange, onInvalid, "aria-describedby": describedBy, "aria-invalid": invalid,
  "aria-label": ariaLabel, "aria-labelledby": labelledBy, ...nativeProps }: FormSelectProps) {
  const generatedId = React.useId();
  const triggerId = id ?? generatedId;
  const errorId = `${triggerId}-error`;
  const nativeRef = React.useRef<HTMLSelectElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const disabledRef = React.useRef(false);
  const [selection, setSelection] = React.useState(() => initialSelectValue(options, value ?? defaultValue));
  const [open, setOpen] = React.useState(false);
  const [fieldsetDisabled, setFieldsetDisabled] = React.useState(false);
  const [validationMessage, setValidationMessage] = React.useState("");
  const selected = value === undefined ? selection : String(value);

  React.useEffect(() => {
    const native = nativeRef.current;
    if (!native) return;
    const syncDisabled = () => {
      const next = native.matches(":disabled");
      // Ancestor fieldsets control native submission and must also close portals.
      // Ignore repeated notifications rather than scheduling redundant renders.
      if (disabledRef.current === next) return;
      disabledRef.current = next;
      setFieldsetDisabled(next);
      if (next) setOpen(false);
    };
    queueMicrotask(syncDisabled);
    const observer = new MutationObserver(syncDisabled);
    for (let parent = native.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === "FIELDSET") observer.observe(parent, { attributes: true, attributeFilter: ["disabled"] });
    }
    const reset = () => queueMicrotask(() => {
      if (value === undefined) setSelection(native.value);
      setValidationMessage("");
      setOpen(false);
    });
    const form = native.form;
    form?.addEventListener("reset", reset);
    return () => { observer.disconnect(); form?.removeEventListener("reset", reset); };
  }, [value, disabled]);

  return <Select items={options} value={selected} disabled={disabled || fieldsetDisabled}
    open={open} onOpenChange={next => {
      if (!next || !nativeRef.current?.matches(":disabled")) setOpen(next);
    }} onValueChange={next => {
      const native = nativeRef.current;
      if (!native || native.matches(":disabled") || next === null) return;
      native.value = next;
      if (value === undefined) setSelection(native.value);
      setValidationMessage("");
      // Dispatch from the real field; controlled callers receive a real select event.
      native.dispatchEvent(new Event("change", { bubbles: true }));
    }}>
    <SelectTrigger id={triggerId} ref={triggerRef} className={className ? `w-full ${className}` : "w-full"}
      aria-label={ariaLabel} aria-labelledby={labelledBy}
      aria-required={nativeProps.required || undefined}
      aria-invalid={invalid || !!validationMessage || undefined}
      aria-describedby={[describedBy, validationMessage ? errorId : undefined].filter(Boolean).join(" ") || undefined}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {options.map(option => <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
        {option.label}
      </SelectItem>)}
    </SelectContent>
    <select {...nativeProps} ref={nativeRef} data-form-select aria-hidden="true" tabIndex={-1}
      className="sr-only" disabled={disabled} value={value} defaultValue={value === undefined ? initialSelectValue(options, defaultValue) : undefined}
      onFocus={() => triggerRef.current?.focus()}
      onChange={event => {
        if (value === undefined) setSelection(event.currentTarget.value);
        setValidationMessage("");
        onChange?.(event);
      }} onInvalid={event => {
        onInvalid?.(event);
        event.preventDefault();
        setValidationMessage(event.currentTarget.validationMessage);
        triggerRef.current?.focus();
      }}>
      {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
    </select>
    {validationMessage && <span id={errorId} role="alert" className="mt-1 block text-sm text-destructive">{validationMessage}</span>}
  </Select>;
}
