const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

export function dailySheetDate(value) {
  const input = String(value ?? '').trim()
  if (!input) return ''
  const iso = input.match(/^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:.*)?$/)
  const local = input.match(/^(\d{1,2})[-/ ](\d{1,2}|[A-Za-z]{3})[-/ ](\d{4}|\d{2})$/)
  if (!iso && !local) return '—'
  const [, yearPart, monthPart, dayPart] = iso || [null,local[3],local[2],local[1]]
  const year = Number(yearPart) + (yearPart.length === 2 ? 2000 : 0)
  const month = /^\d+$/.test(monthPart) ? Number(monthPart) : months.findIndex(name => name.toLowerCase() === monthPart.toLowerCase()) + 1
  const day = Number(dayPart)
  const date = new Date(Date.UTC(year,month - 1,day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '—'
  return String(day).padStart(2,'0') + '-' + months[month - 1] + '-' + String(year).slice(-2)
}
