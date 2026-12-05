export const isAdminTracker = id => id === 'containers' || id === 'payments'
export const mayViewDailyTracker = (role,id) => role === 'admin' || !isAdminTracker(id)
export const isAdminDailySheetCell = key => /^(?:containers-|payments-)/.test(key) || key === 'autofill-5-0'
