const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ')
const normalize = value => clean(value).toLowerCase().replace(/[–—]/g, '-')
export const sizeKey = value => normalize(value)
  .replace(/(?:years?|yrs?|y)\b/g, 'y')
  .replace(/(?:months?|mos?|m)\b/g, 'm')
  .replace(/\s/g, '').replace(/-/g, '/')

const measurementHeader = /\b(?:measurement points?|points? of measure(?:ment)?|measurement description|pom description|description)\b/
const sizeHeader = /^(?:(?:size\s+)?\d{1,2}(?:\s*[/-]\s*\d{1,2})?\s*(?:years?|yrs?|y|months?|mos?|m)?|xxs|xs|s|m|l|xl|xxl|\d[xX]l)(?:\s*\((?:cm|in|inch(?:es)?)\))?$/i
export const isSpecSizeHeader = value => sizeHeader.test(clean(value)) || /^\d{1,2}T$/i.test(clean(value))
const unitKey = value => /\bcm\b|centimet/i.test(value) ? 'cm' : /\binches?\b|\(in\)/i.test(value) ? 'in' : ''

export function readMeasurementChart(rows) {
  const candidates = rows.map((row, index) => {
    const description = row.findIndex(value => measurementHeader.test(normalize(value)))
    if (description < 0) return null
    const sizes = row.flatMap((value, column) => isSpecSizeHeader(value) && column > description ? [{ label:clean(value), column }] : [])
    if (!sizes.length) return null
    const code = row.findIndex(value => /^(pom|code|ref|p\.?o\.?m\.?)$/.test(normalize(value)))
    const tolerance = row.findIndex(value => /^(tol\b|tolerance\b)/.test(normalize(value)))
    return { index, description, sizes, code, tolerance, unit:unitKey(row.join(' ')) }
  }).filter(Boolean)
  if (!candidates.length) throw new Error('No measurement chart was found. Choose a sheet with a measurement description and size headers on the same row.')
  if (candidates.length > 1) throw new Error('This sheet contains multiple measurement charts. Put the chart you want on a separate sheet.')
  const { index, description, sizes, code, tolerance, unit } = candidates[0]
  const measurements = []
  for (const row of rows.slice(index + 1)) {
    const label = clean(row[description])
    if (!label || !sizes.some(size => clean(row[size.column]))) {
      if (measurements.length && !row.some(value => clean(value))) break
      continue
    }
    const nextCode = clean(row[code < 0 ? description + 1 : code])
    measurements.push({
      description:label,
      code: code >= 0 || (!sizes.some(size => size.column === description + 1) && /^[a-z]\d*$/i.test(nextCode)) ? nextCode : '',
      tolerance:clean(row[tolerance]),
      values:Object.fromEntries(sizes.map(size => [size.column, clean(row[size.column])]))
    })
  }
  if (!measurements.length) throw new Error('The measurement chart has no rows with size values.')
  const specRef = rows.slice(0,index).find(row => row.some(value => /^style\s*(?:number|no\.?|#)$/i.test(clean(value))))
  const refColumn = specRef?.findIndex(value => /^style\s*(?:number|no\.?|#)$/i.test(clean(value))) ?? -1
  return { sizes, measurements, unit, specRef: clean(specRef?.slice(refColumn+1).find(value => clean(value))) }
}
