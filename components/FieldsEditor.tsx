"use client";

import type { ExtractedFields } from "@/lib/types";

export interface FieldValues {
  brand: string;
  product_name: string;
  model: string;
  lot_code: string;
  date_code: string;
  upc: string;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_year: string;
}

export const EMPTY_FIELD_VALUES: FieldValues = {
  brand: "",
  product_name: "",
  model: "",
  lot_code: "",
  date_code: "",
  upc: "",
  vehicle_make: "",
  vehicle_model: "",
  vehicle_year: "",
};

export function toFieldValues(f: Partial<ExtractedFields> | FieldValues | null | undefined): FieldValues {
  return {
    brand: f?.brand || "",
    product_name: f?.product_name || "",
    model: f?.model || "",
    lot_code: f?.lot_code || "",
    date_code: f?.date_code || "",
    upc: f?.upc || "",
    vehicle_make: f?.vehicle_make || "",
    vehicle_model: f?.vehicle_model || "",
    vehicle_year: f?.vehicle_year || "",
  };
}

export function cleanFieldValues(f: FieldValues): Partial<FieldValues> {
  const out: Partial<FieldValues> = {};
  (Object.keys(f) as (keyof FieldValues)[]).forEach((k) => {
    const v = (f[k] || "").trim();
    if (v) out[k] = v;
  });
  return out;
}

export function hasAnyField(f: FieldValues): boolean {
  return Boolean(f.brand || f.product_name || f.model || f.upc || f.vehicle_make);
}

interface Props {
  values: FieldValues;
  onChange: (next: FieldValues) => void;
  idPrefix: string;
  showVehicle?: boolean;
}

function Input({
  id,
  label,
  value,
  placeholder,
  onChange,
  className,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <div className={`field ${className || ""}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function FieldsEditor({ values, onChange, idPrefix, showVehicle = true }: Props) {
  const set = (k: keyof FieldValues) => (v: string) => onChange({ ...values, [k]: v });
  return (
    <>
      <div className="fields">
        <Input id={`${idPrefix}-brand`} label="Brand" value={values.brand} placeholder="Nutribullet" onChange={set("brand")} />
        <Input
          id={`${idPrefix}-product`}
          label="Product"
          value={values.product_name}
          placeholder="600 Series personal blender"
          onChange={set("product_name")}
        />
        <Input id={`${idPrefix}-model`} label="Model / SKU" value={values.model} placeholder="DWA11080" onChange={set("model")} />
        <Input id={`${idPrefix}-lot`} label="Lot code" value={values.lot_code} placeholder="MK6201" onChange={set("lot_code")} />
        <Input id={`${idPrefix}-date`} label="Date code" value={values.date_code} placeholder="2022/09" onChange={set("date_code")} />
        <Input id={`${idPrefix}-upc`} label="UPC" value={values.upc} placeholder="5060925298123" onChange={set("upc")} />
      </div>
      {showVehicle && (
        <>
          <div className="divider-row">or a vehicle · NHTSA</div>
          <div className="fields fields-3">
            <Input
              id={`${idPrefix}-make`}
              label="Make"
              value={values.vehicle_make}
              placeholder="Ford"
              onChange={set("vehicle_make")}
            />
            <Input
              id={`${idPrefix}-vmodel`}
              label="Model"
              value={values.vehicle_model}
              placeholder="F-150"
              onChange={set("vehicle_model")}
            />
            <Input
              id={`${idPrefix}-year`}
              label="Model year"
              value={values.vehicle_year}
              placeholder="2025"
              onChange={set("vehicle_year")}
            />
          </div>
        </>
      )}
    </>
  );
}
