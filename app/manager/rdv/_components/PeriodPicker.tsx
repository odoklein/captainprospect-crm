"use client";

import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { memo, useEffect, useRef, useState } from "react";
import { CalendarRange, Check, ChevronDown } from "@/components/icons";
import type { DateField, DatePreset } from "../_types";
import { PERIOD_OPTIONS, toLocalDateInput } from "../_lib/formatters";

/**
 * Period control for SAS RDV: every preset up to "Depuis le début du CRM",
 * an exact range, and which date the period applies to.
 */

interface PeriodPickerProps {
  datePreset: DatePreset;
  dateField: DateField;
  dateFrom: string;
  dateTo: string;
  setDatePreset: (v: DatePreset) => void;
  setDateField: (v: DateField) => void;
  setCustomRange: (from: string, to: string) => void;
}

function frDate(iso: string): string {
  if (!iso) return "…";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function periodLabel(datePreset: DatePreset, dateFrom: string, dateTo: string): string {
  if (datePreset === "custom") {
    if (!dateFrom && !dateTo) return "Personnalisée";
    if (!dateTo) return `Depuis le ${frDate(dateFrom)}`;
    if (!dateFrom) return `Jusqu'au ${frDate(dateTo)}`;
    return `${frDate(dateFrom)} → ${frDate(dateTo)}`;
  }
  return PERIOD_OPTIONS.find((o) => o.key === datePreset)?.label ?? "Période";
}

export const PeriodPicker = memo(function PeriodPicker({
  datePreset,
  dateField,
  dateFrom,
  dateTo,
  setDatePreset,
  setDateField,
  setCustomRange,
}: PeriodPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const pick = (key: DatePreset) => {
    setDatePreset(key);
    setOpen(false);
  };

  const applyCustom = (from: string, to: string) => {
    setCustomRange(from, to);
    setOpen(false);
  };

  const presets = PERIOD_OPTIONS.filter((o) => o.key !== "custom");

  return (
    <div ref={rootRef} style={{ position: "relative", flexShrink: 0 }}>
      <button
        type="button"
        className={`rdv-btn rdv-btn-ghost ${datePreset !== "3months" ? "rdv-period-set" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Choisir la période"
      >
        <CalendarRange size={13} />
        <span style={{ color: "var(--ink3)", fontWeight: 500 }}>{dateField === "callbackDate" ? "RDV prévus" : "RDV créés"} :</span>
        <span style={{ fontWeight: 650, color: "var(--ink)" }}>{periodLabel(datePreset, dateFrom, dateTo)}</span>
        <ChevronDown size={12} style={{ color: "var(--ink3)" }} />
      </button>

      {open && (
        <div className="rdv-popover" role="dialog" aria-label="Période">
          <div className="rdv-eyebrow" style={{ marginBottom: 6 }}>Appliquer la période à</div>
          <div className="rdv-seg" style={{ width: "100%", marginBottom: 12 }} role="group">
            <button
              type="button"
              className={`rdv-seg-btn ${dateField === "createdAt" ? "active" : ""}`}
              style={{ flex: 1, justifyContent: "center" }}
              onClick={() => setDateField("createdAt")}
              title="Quand le SDR a pris le RDV"
            >
              Date de prise du RDV
            </button>
            <button
              type="button"
              className={`rdv-seg-btn ${dateField === "callbackDate" ? "active" : ""}`}
              style={{ flex: 1, justifyContent: "center" }}
              onClick={() => setDateField("callbackDate")}
              title="Quand le rendez-vous a lieu"
            >
              Date du RDV
            </button>
          </div>

          <div className="rdv-eyebrow" style={{ marginBottom: 6 }}>Période</div>
          <div className="rdv-period-grid">
            {presets.map((o) => (
              <button
                key={o.key}
                type="button"
                className={`rdv-period-opt ${datePreset === o.key ? "active" : ""} ${o.key === "all" ? "wide" : ""}`}
                onClick={() => pick(o.key)}
              >
                <span>{o.label}</span>
                {datePreset === o.key && <Check size={13} />}
              </button>
            ))}
          </div>

          <div className="rdv-eyebrow" style={{ margin: "12px 0 6px" }}>Dates précises</div>
          <DateRangePicker
            from={datePreset === "custom" ? dateFrom : ""}
            to={datePreset === "custom" ? dateTo : ""}
            allowOpen
            ariaLabel="Dates précises"
            placeholder="Choisir les dates"
            className="rdv-input"
            style={{ display: "flex", width: "100%", fontSize: 13, padding: "8px 10px" }}
            onChange={applyCustom}
          />
          <button
            type="button"
            className="rdv-link-btn"
            style={{ marginTop: 10 }}
            onClick={() => applyCustom("", toLocalDateInput(new Date()))}
            title="Tout l'historique jusqu'à aujourd'hui"
          >
            Du début à aujourd&apos;hui
          </button>
        </div>
      )}
    </div>
  );
});
