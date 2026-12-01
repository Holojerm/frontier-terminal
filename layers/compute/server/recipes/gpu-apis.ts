// GPU rental prices from documented, unauthenticated price APIs: Microsoft's
// Azure Retail Prices API and Oracle's Cloud Price List API. Both are list
// prices for on-demand (pay-as-you-go) use. Azure's answer also carries each
// size's Spot meter per region, kept beside the pay-as-you-go row it belongs to.

import { gpuOf, gpuRecipe, type GpuRow } from './gpu-prices'

interface AzureItem {
  currencyCode: string
  retailPrice: number
  unitOfMeasure: string
  armRegionName: string
  armSkuName: string
  skuName: string
  productName: string
  type: string
  /** Set on a price that has ended; its successor on the same meter carries none. */
  effectiveEndDate?: string
}

/**
 * GPUs per VM for each Azure H100 size, from Azure's VM size pages (the price
 * API names the SKU, not its GPU count). An unknown size fails the run rather
 * than being divided by a guess.
 */
const AZURE_GPUS_PER_VM: Readonly<Record<string, number>> = {
  ND96: 8,
  NC40: 1,
  NCC40: 1,
  NC80: 2,
}

/** The ND H100 v5 family is the 8-GPU SXM board; the NC families are H100 NVL cards. */
function azureRows(body: string): GpuRow[] {
  const doc = JSON.parse(body) as { Items?: AzureItem[]; NextPageLink?: string | null }
  if (!Array.isArray(doc.Items)) throw new Error('not an Azure retail prices page')
  if (doc.NextPageLink) throw new Error('Azure answered with more than one page')
  const linux = doc.Items.filter(
    (i) =>
      i.type === 'Consumption' &&
      i.currencyCode === 'USD' &&
      !/Windows|\bWin\b/.test(i.productName) &&
      // An ended price stays listed beside the one that replaced it (Spot
      // reprices monthly), so only a meter's open-ended price is read.
      !i.effectiveEndDate,
  )
  // One Spot meter per size and region; two that disagree fail the run.
  const spot = new Map<string, number>()
  for (const item of linux) {
    if (!/\bSpot\b/.test(item.skuName)) continue
    const at = `${item.armSkuName}|${item.armRegionName}`
    const held = spot.get(at)
    if (held !== undefined && held !== item.retailPrice) {
      throw new Error(`${at} has two Spot prices: ${held} and ${item.retailPrice}`)
    }
    spot.set(at, item.retailPrice)
  }
  const rows: GpuRow[] = []
  for (const item of linux) {
    if (/Spot|Low Priority/.test(item.skuName)) continue
    if (item.unitOfMeasure !== '1 Hour')
      throw new Error(`${item.armSkuName}: ${item.unitOfMeasure}`)
    const size = item.armSkuName.match(/^Standard_([A-Z]+\d+)/)?.[1]
    const gpus = size ? AZURE_GPUS_PER_VM[size] : undefined
    if (!gpus) throw new Error(`no GPU count for ${item.armSkuName}`)
    const g = gpuOf(item.armSkuName.replaceAll('_', ' '))
    if (!g) continue
    const nd = item.armSkuName.startsWith('Standard_ND')
    const spotPrice = spot.get(`${item.armSkuName}|${item.armRegionName}`)
    rows.push({
      gpu: g.gpu,
      form_factor: nd ? 'SXM' : 'NVL',
      label: item.armSkuName,
      usd_per_gpu_hour: item.retailPrice / gpus,
      gpus_per_instance: gpus,
      instance_usd_per_hour: item.retailPrice,
      region: item.armRegionName,
      config: item.skuName,
      spot_usd_per_gpu_hour: spotPrice === undefined ? null : spotPrice / gpus,
    })
  }
  return rows
}

interface OracleItem {
  partNumber: string
  displayName: string
  metricName: string
  serviceCategory?: string
  currencyCodeLocalizations?: { currencyCode: string; prices: { model: string; value: number }[] }[]
}

/** The "Compute - GPU" parts priced per GPU-hour; the AI Enterprise software licence is not compute. */
export function oracleRows(body: string): GpuRow[] {
  const doc = JSON.parse(body) as { items?: OracleItem[] }
  if (!Array.isArray(doc.items)) throw new Error('not an Oracle price list')
  const rows: GpuRow[] = []
  for (const item of doc.items) {
    if (item.serviceCategory !== 'Compute - GPU' || item.metricName !== 'GPU Per Hour') continue
    if (/AI Enterprise/i.test(item.displayName)) continue
    const g = gpuOf(item.displayName)
    if (!g) continue
    const price = item.currencyCodeLocalizations
      ?.find((c) => c.currencyCode === 'USD')
      ?.prices.find((p) => p.model === 'PAY_AS_YOU_GO')?.value
    if (typeof price !== 'number') throw new Error(`${item.partNumber}: no pay-as-you-go USD price`)
    rows.push({
      ...g,
      label: item.displayName,
      usd_per_gpu_hour: price,
      gpus_per_instance: null,
      instance_usd_per_hour: null,
      region: null,
      config: item.partNumber,
    })
  }
  return rows
}

export const GPU_AZURE = gpuRecipe({
  id: 'gpu-azure',
  company: 'microsoft',
  url: "https://prices.azure.com/api/retail/prices?$filter=serviceName%20eq%20'Virtual%20Machines'%20and%20priceType%20eq%20'Consumption'%20and%20contains(armSkuName,'H100')",
  ext: 'json',
  description: 'Azure H100 VM pay-as-you-go prices per region (Azure Retail Prices API)',
  rows: azureRows,
  // 2: the spot price beside each row, read from 2026-11-20.
  revision: 2,
})

export const GPU_ORACLE = gpuRecipe({
  id: 'gpu-oracle',
  company: 'oracle',
  url: 'https://apexapps.oracle.com/pls/apex/cetools/api/v1/products/?currencyCode=USD',
  ext: 'json',
  description: 'Oracle Cloud GPU pay-as-you-go list prices per GPU-hour (Price List API)',
  rows: oracleRows,
})
