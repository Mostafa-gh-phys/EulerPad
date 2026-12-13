import type {MeasurementUnit} from '../types/notebook';

// Standard CSS reference DPI (96 CSS px = 1 inch = 25.4 mm = 2.54 cm = 72 pt)
const PX_PER_INCH = 96;
const MM_PER_INCH = 25.4;
const PT_PER_INCH = 72;

export const MEASUREMENT_UNITS: Array<{
  id: MeasurementUnit;
  label: string;
  fullName: string;
}> = [
  {id: 'px', label: 'px', fullName: 'Pixels (96 DPI)'},
  {id: 'mm', label: 'mm', fullName: 'Millimeters'},
  {id: 'cm', label: 'cm', fullName: 'Centimeters'},
  {id: 'pt', label: 'pt', fullName: 'Points (Typographic)'},
];

export function pxToUnit(px: number, unit: MeasurementUnit): number {
  switch (unit) {
    case 'mm':
      return (px * MM_PER_INCH) / PX_PER_INCH;
    case 'cm':
      return (px * (MM_PER_INCH / 10)) / PX_PER_INCH;
    case 'pt':
      return (px * PT_PER_INCH) / PX_PER_INCH;
    case 'px':
    default:
      return px;
  }
}

export function unitToPx(value: number, unit: MeasurementUnit): number {
  switch (unit) {
    case 'mm':
      return (value * PX_PER_INCH) / MM_PER_INCH;
    case 'cm':
      return (value * PX_PER_INCH) / (MM_PER_INCH / 10);
    case 'pt':
      return (value * PX_PER_INCH) / PT_PER_INCH;
    case 'px':
    default:
      return value;
  }
}

export function formatUnitValue(
  px: number,
  unit: MeasurementUnit,
  decimals?: number
): string {
  const val = pxToUnit(px, unit);
  const d =
    decimals ??
    (unit === 'px' ? (Number.isInteger(val) ? 0 : 1) : unit === 'cm' ? 2 : 1);
  return `${Number(val.toFixed(d))}${unit}`;
}
