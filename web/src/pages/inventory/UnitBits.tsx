import type { Unit } from '@yawar/shared/inventory';
import { expiryLevel, expiryText, formatUnitDate, unitStatusText, unitStatusTone } from '@yawar/shared/inventoryView';
import { TriangleAlert } from 'lucide-react';
import { Icon, Select } from '../../ui';
import { ALL_BANKS, CRITICAL_STOCK } from './inventoryText';

/** A stock below its minimum (the server says so): an icon AND the words «Stock crítico», never colour alone. */
export function CriticalMark() {
  return (
    <span className="inv-critical">
      <Icon icon={TriangleAlert} size={16} />
      {CRITICAL_STOCK}
    </span>
  );
}

/** The status of a unit: always its words, with the colour family of the status around them (never colour alone). */
export function StatusBadge({ status }: { status: string }) {
  return <span className={`inv-badge inv-badge--${unitStatusTone(status)}`}>{unitStatusText(status)}</span>;
}

/**
 * The expiry of a unit: the date and, while the unit is still in the stock, how long is left. A unit that expires soon or is
 * expired (the server says so) is highlighted with a mark AND its words.
 */
export function Expiry({ unit, now }: { unit: Pick<Unit, 'expired' | 'expiresAt' | 'status'>; now: string }) {
  const level = expiryLevel(unit, now);
  return (
    <span className={`inv-expiry inv-expiry--${level}`}>
      <span>{formatUnitDate(unit.expiresAt)}</span>
      {level !== 'closed' && <span className="inv-expiry__left">{expiryText(unit, now)}</span>}
    </span>
  );
}

export interface OptionSelectProps<Value extends string> {
  label: string;
  /** What the empty option says («Todos», «Todas»…). */
  all: string;
  value: Value | '';
  options: ReadonlyArray<{ value: Value; label: string }>;
  onChange: (value: Value | '') => void;
  disabled?: boolean;
}

/** A filter: «all» plus the options of the contract. */
export function OptionSelect<Value extends string>({ label, all, value, options, onChange, disabled }: OptionSelectProps<Value>) {
  return (
    <Select label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as Value | '')}>
      <option value="">{all}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

export interface BankSelectProps {
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  /** The label of a chosen bank the catalogue does not list (it came in the address). */
  unknownLabel?: (bankId: string) => string;
  onChange: (bankId: string) => void;
}

/** The bank filter: every bank, or one of the catalogue of donation points. */
export function BankSelect({ value, options, unknownLabel, onChange }: BankSelectProps) {
  const listed = value === '' || options.some((option) => option.value === value);
  return (
    <Select label="Banco" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{ALL_BANKS}</option>
      {!listed && <option value={value}>{unknownLabel ? unknownLabel(value) : value}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}
