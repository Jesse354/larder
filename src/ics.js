const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABELS = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday'
};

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

function formatLocalDate(date) {
  return date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate());
}

function addDays(isoDate, offset) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + offset);
  return dt;
}

function recipeMapFrom(recipes) {
  return new Map((recipes || []).map((r) => [r.id, r]));
}

function dayRecipesFor(mealPlan, recipeMap, dayKey) {
  const ids = (mealPlan && mealPlan.days && mealPlan.days[dayKey]) || [];
  return ids.map((id) => recipeMap.get(id)).filter(Boolean);
}

export function mealPlanHasMeals(mealPlan, recipes) {
  const recipeMap = recipeMapFrom(recipes);
  return DAY_ORDER.some((dayKey) => dayRecipesFor(mealPlan, recipeMap, dayKey).length > 0);
}

export function weekIcsFilename(mealPlan) {
  const week = (mealPlan && mealPlan.weekStartIso) || 'week';
  return `larder-week-${week}.ics`;
}

export function buildWeekPlanSummary(mealPlan, recipes, { includeIngredients = false, appUrl = '' } = {}) {
  const recipeMap = recipeMapFrom(recipes);
  const week = (mealPlan && mealPlan.weekStartIso) || '';
  const header = `Larder meal plan${week ? ` — week of ${week}` : ''}`;
  const openLine = 'Open Larder to view or update the plan' + (appUrl ? `: ${appUrl}` : '.');

  if (!mealPlanHasMeals(mealPlan, recipes)) {
    return [header, '', 'No meals are planned yet.', '', openLine].join('\n');
  }

  const lines = [header, ''];

  DAY_ORDER.forEach((dayKey) => {
    const dayRecipes = dayRecipesFor(mealPlan, recipeMap, dayKey);
    if (!dayRecipes.length) {
      lines.push(`${DAY_LABELS[dayKey]}: —`);
      return;
    }
    lines.push(`${DAY_LABELS[dayKey]}: ${dayRecipes.map((r) => r.name).join(' + ')}`);
    if (includeIngredients) {
      dayRecipes.forEach((r) => {
        const ings = (r.ingredients || []).map((i) => `${i.qty} ${i.unit} ${i.name}`).join(', ');
        if (ings) lines.push(`  ${r.name}: ${ings}`);
      });
    }
  });

  lines.push('');
  lines.push(openLine);
  return lines.join('\n');
}

function weekStartIso(mealPlan) {
  const week = mealPlan && mealPlan.weekStartIso;
  if (week && /^\d{4}-\d{2}-\d{2}$/.test(week)) return week;
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function weekStartDate(mealPlan) {
  return addDays(weekStartIso(mealPlan), 0);
}

function emptyWeekEvent(mealPlan) {
  const startDate = weekStartDate(mealPlan);
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + 1);
  const weekKey = weekStartIso(mealPlan);

  return [
    'BEGIN:VEVENT',
    `UID:larder-${weekKey}-empty@larder.app`,
    `DTSTAMP:${formatUtcStamp()}`,
    `DTSTART;VALUE=DATE:${formatLocalDate(startDate)}`,
    `DTEND;VALUE=DATE:${formatLocalDate(endDate)}`,
    'SUMMARY:No meals planned yet',
    'DESCRIPTION:This Larder Meal Calendar has no dinners scheduled yet. Open Larder to add meals and share an updated calendar.',
    'TRANSP:TRANSPARENT',
    'END:VEVENT'
  ].join('\r\n');
}

export function buildWeekCalendar(mealPlan, recipes) {
  const recipeMap = recipeMapFrom(recipes);
  const events = [];

  DAY_ORDER.forEach((dayKey, idx) => {
    const dayRecipes = dayRecipesFor(mealPlan, recipeMap, dayKey);
    if (!dayRecipes.length) return;

    const dateObj = addDays(weekStartIso(mealPlan), idx);
    const title = `Dinner: ${dayRecipes.map((r) => r.name).join(' + ')}`;
    const lines = ['Planned in Larder.'];
    dayRecipes.forEach((r) => {
      const ingList = (r.ingredients || []).map((i) => `- ${i.qty} ${i.unit} ${i.name}`).join('\n');
      lines.push(`${r.name} (${r.servings || 4} servings)\n${ingList}`);
    });

    events.push([
      'BEGIN:VEVENT',
      `UID:larder-${weekStartIso(mealPlan)}-${dayKey}@larder.app`,
      `DTSTAMP:${formatUtcStamp()}`,
      `DTSTART:${formatLocalDateTime(dateObj, 18, 0)}`,
      `DTEND:${formatLocalDateTime(dateObj, 19, 0)}`,
      `SUMMARY:${escapeIcsText(title)}`,
      `DESCRIPTION:${escapeIcsText(lines.join('\n\n'))}`,
      'END:VEVENT'
    ].join('\r\n'));
  });

  if (!events.length) events.push(emptyWeekEvent(mealPlan));

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Larder//Meal Planner v0.1//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Larder Meal Calendar',
    ...events,
    'END:VCALENDAR',
    ''
  ].join('\r\n');
}

export function weekPlanIcsFile(mealPlan, recipes) {
  const content = buildWeekCalendar(mealPlan, recipes);
  const filename = weekIcsFilename(mealPlan);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const file = new File([blob], filename, { type: 'text/calendar' });
  return { content, filename, blob, file };
}

export function downloadWeekPlanIcs(mealPlan, recipes) {
  const packed = weekPlanIcsFile(mealPlan, recipes);

  const url = URL.createObjectURL(packed.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = packed.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

export async function shareWeekPlan(mealPlan, recipes, appUrl = '') {
  const packed = weekPlanIcsFile(mealPlan, recipes);
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return 'unsupported';

  const text = buildWeekPlanSummary(mealPlan, recipes, { includeIngredients: false, appUrl });
  const payload = {
    title: 'Larder Weekly Meal Plan',
    text
  };

  try {
    if (navigator.canShare && navigator.canShare({ files: [packed.file] })) {
      await navigator.share({ ...payload, files: [packed.file] });
    } else {
      await navigator.share(payload);
    }
    return 'shared';
  } catch (err) {
    if (err && err.name === 'AbortError') return 'cancelled';
    return 'failed';
  }
}
