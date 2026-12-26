import { Prisma, type FixedAsset } from '@prisma/client';

const millisecondsInDay = 86_400_000;
export const assetDate = (day: string) => new Date(day + 'T00:00:00Z');
export const isoAssetDate = (day: Date) => day.toISOString().slice(0, 10);
export const addAssetDays = (day: Date, amount: number) => new Date(day.getTime() + amount * millisecondsInDay);

export function addAssetMonths(day: Date, months: number) {
  const month = day.getUTCMonth() + months;
  const end = new Date(Date.UTC(day.getUTCFullYear(), month + 1, 0));
  return new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(day.getUTCDate(), end.getUTCDate())));
}

export function lastDayOfAssetMonth(day: Date) {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0));
}

function prorate(asset: FixedAsset, through: Date) {
  if (!asset.depreciationStart || !asset.serviceEndsOn || through < asset.depreciationStart) return new Prisma.Decimal(0);
  const duration = BigInt((asset.serviceEndsOn.getTime() - asset.depreciationStart.getTime()) / millisecondsInDay);
  const elapsed = BigInt((through.getTime() - asset.depreciationStart.getTime()) / millisecondsInDay + 1);
  const total = BigInt(asset.depreciationBasis.toFixed(4).replace('.', ''));
  const units = (total * (elapsed < duration ? elapsed : duration) * 2n + duration) / (duration * 2n);
  const decimal = units.toString().padStart(5, '0');
  return new Prisma.Decimal(decimal.slice(0, -4) + '.' + decimal.slice(-4));
}

export function assetDepreciation(asset: FixedAsset, previous: Date, through: Date) {
  return prorate(asset, through).minus(prorate(asset, previous));
}

export function depreciationSchedule(asset: FixedAsset) {
  if (asset.status !== 'inService' || !asset.depreciatedThrough || !asset.serviceEndsOn) return [];
  const end = addAssetDays(asset.serviceEndsOn, -1);
  const rows: { from: string; through: string; amount: string; bookValue: string }[] = [];
  let previous = asset.depreciatedThrough;
  let bookValue = asset.gross.minus(asset.accumulated);
  while (previous < end) {
    const from = addAssetDays(previous, 1);
    const month = lastDayOfAssetMonth(from);
    const through = month < end ? month : end;
    const amount = assetDepreciation(asset, previous, through);
    bookValue = bookValue.minus(amount);
    rows.push({ from: isoAssetDate(from), through: isoAssetDate(through), amount: amount.toFixed(4), bookValue: bookValue.toFixed(4) });
    previous = through;
  }
  return rows;
}
