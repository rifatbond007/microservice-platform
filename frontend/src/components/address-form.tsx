import { useState } from 'react';
import { getErrorMessage, type AddressInput } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface Address extends AddressInput {
  id: string;
  isDefault: boolean;
}

const FIELDS: { key: keyof AddressInput; label: string; autoComplete: string; optional?: boolean; wide?: boolean }[] = [
  { key: 'firstName', label: 'First name', autoComplete: 'given-name' },
  { key: 'lastName', label: 'Last name', autoComplete: 'family-name' },
  { key: 'addressLine1', label: 'Street address', autoComplete: 'address-line1', wide: true },
  { key: 'addressLine2', label: 'Apartment, suite (optional)', autoComplete: 'address-line2', optional: true, wide: true },
  { key: 'city', label: 'City', autoComplete: 'address-level2' },
  { key: 'state', label: 'State or region', autoComplete: 'address-level1' },
  { key: 'postalCode', label: 'Postal code', autoComplete: 'postal-code' },
  { key: 'country', label: 'Country code (e.g. US)', autoComplete: 'country' },
  { key: 'phone', label: 'Phone (optional)', autoComplete: 'tel', optional: true, wide: true },
];

const EMPTY: AddressInput = {
  firstName: '', lastName: '', addressLine1: '', addressLine2: '', city: '', state: '',
  postalCode: '', country: '', phone: '', isDefault: false,
};

interface Props {
  initial?: Partial<AddressInput>;
  onSubmit: (data: AddressInput) => Promise<void>;
  onCancel: () => void;
}

export function AddressForm({ initial, onSubmit, onCancel }: Props) {
  const [form, setForm] = useState<AddressInput>(() => {
    const start = { ...EMPTY };
    for (const { key } of FIELDS) if (initial?.[key]) Object.assign(start, { [key]: initial[key] });
    start.isDefault = initial?.isDefault ?? false;
    return start;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSubmit({
        ...form,
        country: form.country.trim().toUpperCase(),
        // null clears a saved value; a new address just leaves it out.
        addressLine2: form.addressLine2 || (initial ? null : undefined),
        phone: form.phone || (initial ? null : undefined),
      });
    } catch (err) {
      setError(getErrorMessage(err, 'Could not save the address'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        {FIELDS.map(({ key, label, autoComplete, optional, wide }) => (
          <div key={key} className={wide ? 'col-span-2 space-y-2' : 'space-y-2'}>
            <Label htmlFor={`address-${key}`}>{label}</Label>
            <Input
              id={`address-${key}`}
              autoComplete={autoComplete}
              value={(form[key] as string) ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              required={!optional}
              {...(key === 'country' && { minLength: 2, maxLength: 2, pattern: '[A-Za-z]{2}' })}
            />
          </div>
        ))}
      </div>
      <label className="flex items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          checked={form.isDefault}
          onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
          className="h-4 w-4 accent-primary"
        />
        Set as default address
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-3">
        <Button type="button" variant="outline" onClick={onCancel} className="rounded-full">Cancel</Button>
        <Button type="submit" disabled={saving} className="rounded-full">{saving ? 'Saving...' : 'Save address'}</Button>
      </div>
    </form>
  );
}
