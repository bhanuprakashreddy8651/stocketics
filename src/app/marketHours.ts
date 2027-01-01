const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** NSE trades 9:15 to 15:30, Monday to Friday. */
export function tradingHours(now = Date.now()) {
  const p = Object.fromEntries(clock.formatToParts(now).map(x => [x.type, x.value])); const at = Number(p.hour) * 60 + Number(p.minute);
  return !['Sat', 'Sun'].includes(p.weekday) && at >= 555 && at < 930;
}
