const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function pad(n) {
  return String(n).padStart(2, '0');
}

function escapeIcsText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatUtcStamp(date = new Date()) {
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) + 'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) + 'Z'
  );
}

function formatLocalDateTime(date, hour, minute = 0) {
  return (
    date.getFullYear() +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) + 'T' +
    pad(hour) + pad(minute) + '00'
  );
}

function addDays(isoDate, offset) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + offset);
  return dt;
}

export function buildWeekCalendar(mealPlan, recipes, partnerName = '') {
  const recipeMap = new Map((recipes || []).map((r) => [r.id, r]));
  const events = [];

  DAY_ORDER.forEach((dayKey, idx) => {
    const ids = (mealPlan && mealPlan.days && mealPlan.days[dayKey]) || [];
    if (!ids.length) return;

    const dateObj = addDays(mealPlan.weekStartIso, idx);
    const dayRecipes = ids.map((id) => recipeMap.get(id)).filter(Boolean);
    if (!dayRecipes.length) return;

    const title = `Dinner: ${dayRecipes.map((r) => r.name).join(' + ')}`;
    const lines = [];
    if (partnerName) lines.push(`Planned in Larder for ${partnerName} & household.`);
    dayRecipes.forEach((r) => {
      const ingList = (r.ingredients || []).map((i) => `- ${i.qty} ${i.unit} ${i.name}`).join('\n');
      lines.push(`${r.name} (${r.servings || 4} servings)\n${ingList}`);
    });

    events.push([
      'BEGIN:VEVENT',
      `UID:larder-${mealPlan.weekStartIso}-${dayKey}@larder.app`,
      `DTSTAMP:${formatUtcStamp()}`,
      `DTSTART:${formatLocalDateTime(dateObj, 18, 0)}`,
      `DTEND:${formatLocalDateTime(dateObj, 19, 0)}`,
      `SUMMARY:${escapeIcsText(title)}`,
      `DESCRIPTION:${escapeIcsText(lines.join('\n\n'))}`,
      'END:VEVENT'
    ].join('\r\n'));
  });

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Larder//Meal Planner v0.1//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events,
    'END:VCALENDAR',
    ''
  ].join('\r\n');
}

export async function exportWeekPlanIcs(mealPlan, recipes, partnerName = '') {
  const content = buildWeekCalendar(mealPlan, recipes, partnerName);
  if (!content.includes('BEGIN:VEVENT')) return 'empty';

  const filename = `larder-week-${mealPlan.weekStartIso}.ics`;
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const file = new File([blob], filename, { type: 'text/calendar' });

  if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: 'Larder Weekly Meal Plan',
        text: 'Here is our meal plan for the week!',
        files: [file]
      });
      return 'shared';
    } catch (_) {}
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
