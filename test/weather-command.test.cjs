const { test } = require('node:test');
const assert = require('node:assert/strict');
const weather = require('../lib/weather-command');

const local = [
  'weather', 'my weather', "what's my weather", 'what is my weather', 'what’s my weather',
  "what's the weather", 'what is the weather', "how's the weather", 'how is my weather',
  "what's the weather like", 'what is my weather like today', 'weather today',
  "today's weather", 'today’s weather', 'current weather', 'local weather',
  'my local weather', 'weather forecast', 'weather forecast today', 'forecast',
  'my forecast', 'show me the weather', 'tell me my weather', 'give me the weather',
  'check the weather', 'get my weather', 'weather here', 'weather near me',
  'weather in my area', 'weather in my city', 'weather in my location',
  'weather for me', 'weather for today', 'weather right now', 'weather near me today',
];
const cities = [
  ['weather in Chicago', 'Chicago'], ['weather for Paris', 'Paris'], ['weather of Tokyo', 'Tokyo'],
  ['weather at London', 'London'], ['weather New York', 'New York'], ['New York weather', 'New York'],
  ["what's the weather in São Paulo", 'São Paulo'], ['what’s my weather in London', 'London'],
  ['what is the weather like in New York', 'New York'], ['how is the weather for Paris', 'Paris'],
  ['weather in St. Louis', 'St. Louis'], ['weather in Washington, DC', 'Washington, DC'],
  ['Chicago forecast', 'Chicago'], ['weather forecast in Chicago', 'Chicago'],
  ['show me the weather in Chicago today', 'Chicago'], ['Chicago weather today', 'Chicago'],
];
test('personal and local weather phrases never become city names', () => {
  for (const phrase of local) for (const punctuation of ['', '?', '!', '.']) {
    const query = '  ' + phrase + punctuation + '  ';
    assert.ok(weather.commandPattern.test(query), query);
    assert.deepEqual(weather.parse(query), { location: null }, query);
  }
});
test('explicit weather cities retain spelling, accents and internal punctuation', () => {
  for (const [phrase, location] of cities) for (const punctuation of ['', '?', '!', '.']) {
    assert.ok(weather.commandPattern.test(phrase + punctuation), phrase);
    assert.deepEqual(weather.parse(phrase + punctuation), { location }, phrase);
  }
});
test('unfinished locations ask for a city, and unsupported forecasts are not geocoded', () => {
  for (const query of ['weather in', 'weather for', "what's the weather like in?"]) {
    assert.deepEqual(weather.parse(query), { location: '' }, query);
  }
  assert.deepEqual(weather.parse('weather tonight in'), { location: '', period: 'tonight' });
  for (const query of ['weather next week', 'weather next friday', 'weather in Chicago this week', 'weather tomorrow night',
    'day after tomorrow weather', 'weather tomorrow and friday', 'forecast for saturday morning', 'weather today and tomorrow',
    'weather now and tomorrow', 'weather today or tomorrow', 'weather in Paris today and tomorrow', 'weather for Saturday and Sunday',
    'weather for Saturday & Sunday', 'weather today and tomorrow in Paris', 'weather for today and tomorrow in Paris',
    'weather Saturday and Sunday in Rome', 'weather later tonight', 'weather early tomorrow', 'weather after tomorrow',
    'weather until Friday', 'weather today vs tomorrow', 'weather for later tonight', 'weather at noon tomorrow', 'later tonight weather',
    // A time of day after the period is part of it, not a place ("noon" geocodes to Moon, "midnight" to Midnight).
    'weather tomorrow at noon', 'weather tomorrow at night', 'weather tonight at midnight', 'weather tomorrow at lunch',
    'weather tomorrow in the morning', 'weather tomorrow in the afternoon', 'weather tomorrow in the evening', 'weather tonight at 8pm',
    'weather tomorrow at 3 pm', 'weather on Saturday in the morning', 'weather at noon', 'weather in Paris tomorrow at 10',
    'weather in a few hours', 'weather tomorrow around 5 p.m.', 'weather early this weekend', 'weather until this weekend',
    'weather tomorrow and the day after', 'weather tomorrow compared to today',
    'weather at noon this weekend', 'midday weather tomorrow', 'weather later this weekend', 'weather in the morning this weekend',
    // A past day is not the coming one, and "last" is no place (it geocodes to Last, Armenia).
    'weather last weekend', 'weather for last weekend', 'last weekend weather', 'last weather this weekend', 'weather last Friday',
    'weather this past weekend', 'weather last weekend in Paris', 'weather previous Sunday', 'weather yesterday', 'weather every Friday']) {
    assert.ok(weather.commandPattern.test(query), query);
    assert.deepEqual(weather.parse(query), { unsupportedPeriod: true }, query);
  }
  // A period said in the middle leaves the place unclear; the period itself is in range, so this is not "too far ahead".
  // Activity words are turned away outside "in" or "of" too, since some are exact town names ("wedding" is Wedding, Berlin).
  for (const query of ['weather tomorrow Paris', 'weather tonight London', 'weather tomorrow fishing', 'weather this weekend golf',
    'weather for camping tomorrow', 'weather for wedding this weekend', 'weather tomorrow at the beach']) {
    assert.ok(weather.commandPattern.test(query), query);
    assert.deepEqual(weather.parse(query), { unsupportedPeriod: true, unclearPlace: true }, query);
  }
});
test('politeness and a vocative at the end are not places', () => {
  for (const [query, location, period] of [['weather tomorrow please', null, 'tomorrow'], ['weather for tomorrow please', null, 'tomorrow'],
    ['weather this weekend please', null, 'weekend'], ['weather tomorrow thanks', null, 'tomorrow'], ['weather tomorrow, thank you', null, 'tomorrow'],
    ["what's the weather tonight cortana?", null, 'tonight'], ['weather please', null], ["what's the weather, Cortana", null],
    ['weather in Paris tomorrow, please', 'Paris', 'tomorrow'], ['weather in Paris please', 'Paris'], ['Paris weather please', 'Paris']]) {
    assert.ok(weather.commandPattern.test(query), query);
    assert.deepEqual(weather.parse(query), period ? { location, period } : { location }, query);
  }
});
test('with a period, a place outside "in" or "of" must match the geocoded name', () => {
  for (const [query, location, period] of [['weather Paris tomorrow', 'Paris', 'tomorrow'], ['weather for Paris tomorrow', 'Paris', 'tomorrow'],
    ['forecast for London this weekend', 'London', 'weekend'], ['weather for New York on Saturday', 'New York', 'saturday'],
    ['weather for St. Louis this weekend', 'St. Louis', 'weekend'], ['weather at Heathrow tomorrow', 'Heathrow', 'tomorrow'],
    ['weather tomorrow at work', 'work', 'tomorrow'], ['weather for Bad Homburg tomorrow', 'Bad Homburg', 'tomorrow'],
    ["tomorrow's weather Paris", 'Paris', 'tomorrow'], ['lake weather tomorrow', 'lake', 'tomorrow']]) {
    assert.deepEqual(weather.parse(query), { location, period, exact: true }, query);
  }
  for (const [spoken, name] of [['New York', 'New York'], ['sao paulo', 'São Paulo'], ['St. Louis', 'St Louis'], ['the hague', 'The Hague'], ['Zürich', 'Zurich']]) {
    assert.ok(weather.sameName(spoken, name), spoken);
  }
  // Live Open-Meteo answers for leftover words, and names that need "in": "weather in Frankfurt tomorrow".
  for (const [spoken, name] of [['noon', 'Moon'], ['home', 'Homyel'], ['work', 'Workum'], ['fishing', 'Fishing Creek'], ['later', 'Latera'],
    ['all', 'Allo'], ['Frankfurt', 'Frankfurt am Main'], ['東京', 'Tokyo'], ['東京', 'Москва']]) {
    assert.equal(weather.sameName(spoken, name), false, spoken);
  }
});
test('forecast periods are separated from the place wherever they are said', () => {
  const requests = [
    ['weather tomorrow', null, 'tomorrow'], ["tomorrow's weather", null, 'tomorrow'], ['what’s tomorrow’s weather', null, 'tomorrow'],
    ['what is weather tomorrow', null, 'tomorrow'], ['what will the weather be like tomorrow', null, 'tomorrow'],
    ['forecast for tonight', null, 'tonight'], ['tonight’s forecast', null, 'tonight'], ['my weather this weekend', null, 'weekend'],
    ["how's the weather going to be this weekend", null, 'weekend'], ['weather on Saturday', null, 'saturday'],
    ['weather in Chicago tomorrow', 'Chicago', 'tomorrow'], ["tomorrow's weather in Chicago", 'Chicago', 'tomorrow'],
    ['what is the weather like tomorrow in New York', 'New York', 'tomorrow'], ['São Paulo weather tonight', 'São Paulo', 'tonight'],
    ['weekend forecast for Paris', 'Paris', 'weekend'], ['Paris weather for the weekend', 'Paris', 'weekend'],
    ['this weekend’s weather in Rome', 'Rome', 'weekend'], ['Chicago forecast Saturday', 'Chicago', 'saturday'],
    ['what will the weather be in Paris on Sunday', 'Paris', 'sunday'], ['weather in Friday Harbor on Friday', 'Friday Harbor', 'friday'],
    ['whats the weather tomorrow', null, 'tomorrow'], ['hows the weather tomorrow', null, 'tomorrow'], ['how will the weather look on Friday', null, 'friday'],
    ['weather tomorrow near me', null, 'tomorrow'], ['weather tomorrow here', null, 'tomorrow'], ['weather tonight here', null, 'tonight'],
    ['weather on Saturday near me', null, 'saturday'], ['New York weather tomorrow', 'New York', 'tomorrow'],
    ['São Paulo weather Saturday', 'São Paulo', 'saturday'], ['weather of Tokyo tomorrow', 'Tokyo', 'tomorrow'], ["tomorrow's forecast for Paris", 'Paris', 'tomorrow'], ['weather tomorrow in my area', null, 'tomorrow'],
    ["how's the weather looking tomorrow", null, 'tomorrow'], ["what's the weather doing tomorrow", null, 'tomorrow'],
    ['what will the weather be doing tomorrow', null, 'tomorrow'], ["what's the weather going to do this weekend", null, 'weekend'],
    ["how's the weather supposed to be tomorrow", null, 'tomorrow'], ['what is the weather forecast saying for tomorrow', null, 'tomorrow'],
    ['weather this coming weekend', null, 'weekend'], ['weather in Paris this coming weekend', 'Paris', 'weekend'],
    ["what's the weather all weekend", null, 'weekend'], ['all weekend weather', null, 'weekend'], ['weather in Paris during the weekend', 'Paris', 'weekend'],
    ['weather the whole weekend', null, 'weekend'], ['weather upcoming weekend', null, 'weekend'],
    ['weather in The Hague tonight', 'The Hague', 'tonight'], ['weather tomorrow at home', null, 'tomorrow'], ['weather in town tomorrow', null, 'tomorrow'],
  ];
  // A place before "weather" or after "for" is used only if the geocoder returns that name.
  const exact = new Set(['São Paulo weather tonight', 'weekend forecast for Paris', 'Paris weather for the weekend', 'Chicago forecast Saturday',
    'New York weather tomorrow', 'São Paulo weather Saturday', "tomorrow's forecast for Paris"]);
  for (const [phrase, location, period] of requests) for (const punctuation of ['', '?']) {
    assert.ok(weather.commandPattern.test(phrase + punctuation), phrase);
    assert.deepEqual(weather.parse(phrase + punctuation), { location, period, ...exact.has(phrase) && { exact: true } }, phrase);
  }
});
test('places named after days stay places', () => {
  for (const [phrase, location] of [['weather for Friday Harbor', 'Friday Harbor'], ['Friday Harbor weather', 'Friday Harbor'],
    ['Sunday River weather', 'Sunday River'], ['weather Bern', 'Bern'], ['weather Lookout Mountain', 'Lookout Mountain'],
    ['The Hague weather', 'The Hague'], ['Isle of Man weather', 'Isle of Man'], ['Bad Homburg weather', 'Bad Homburg'],
    ['weather Mapleton', 'Mapleton'], ['weather in Radar Hill', 'Radar Hill'], ['weather Channel Islands', 'Channel Islands'],
    ['weather Station Peak', 'Station Peak'], ['Virginia Beach weather', 'Virginia Beach'], ['Silver Spring weather', 'Silver Spring'],
    ['Great Falls weather', 'Great Falls'], ['Cold Spring weather', 'Cold Spring'], ['weather Alert Bay', 'Alert Bay']]) {
    assert.deepEqual(weather.parse(phrase), { location }, phrase);
  }
});
test('places named after times of day stay places', () => {
  for (const [phrase, location] of [['weather at Sunset Beach', 'Sunset Beach'], ['weather at Sunrise Beach', 'Sunrise Beach'],
    ['weather in Midnight', 'Midnight'], ['weather in Lunch Creek', 'Lunch Creek'], ['weather at Night Hawk', 'Night Hawk']]) {
    assert.deepEqual(weather.parse(phrase), { location }, phrase);
  }
});
// Saturday 12 December 2026, 14:30 in Chicago (UTC-6).
const afternoon = Date.UTC(2026, 11, 12, 20, 30);
const daily = {
  utc_offset_seconds: -21600,
  daily: {
    time: ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'],
    weather_code: [55, 3, 73, 3, 71, 73, 3],
    temperature_2m_max: [13.5, 5.6, 4.5, 1.8, 1.7, 2.0, 0.2],
    temperature_2m_min: [1.9, -0.4, -0.7, -1.8, -2.4, -0.6, -1.8],
    precipitation_probability_max: [26, 23, null, 35, 13, 21, 6],
  },
};
test('forecast days come from the place’s own calendar', () => {
  assert.deepEqual(weather.forecast('tomorrow', daily, afternoon), [{ label: 'Tomorrow', code: 3, high: 5.6, low: -0.4, rain: 23 }]);
  assert.deepEqual(weather.forecast('monday', daily, afternoon), [{ label: 'Monday', code: 73, high: 4.5, low: -0.7, rain: null }]);
  assert.deepEqual(weather.forecast('saturday', daily, afternoon).map(day => day.label), ['Today']);
  assert.deepEqual(weather.forecast('friday', daily, afternoon).map(day => day.high), [0.2]);
  assert.deepEqual(weather.forecast('weekend', daily, afternoon).map(day => day.label), ['Today', 'Sunday']);
  const fromSunday = { ...daily, daily: Object.fromEntries(Object.entries(daily.daily).map(([key, values]) => [key, values.slice(1)])) };
  assert.deepEqual(weather.forecast('weekend', fromSunday, afternoon).map(day => [day.label, day.high]), [['Today', 5.6]]);
  const fromMonday = { ...daily, daily: { ...daily.daily, time: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'] } };
  assert.deepEqual(weather.forecast('weekend', fromMonday, afternoon).map(day => [day.label, day.high]), [['Saturday', 2.0], ['Sunday', 0.2]]);
});
test('tonight runs from the evening to 6 a.m., or from now when it is already late', () => {
  const time = [], temperature_2m = [], weather_code = [], precipitation_probability = [];
  for (const [date, offset] of [['2026-12-12', 0], ['2026-12-13', 24]]) for (let hour = 0; hour < 24; hour++) {
    time.push(`${date}T${String(hour).padStart(2, '0')}:00`);
    temperature_2m.push(offset + hour); weather_code.push(hour === 17 ? 95 : hour === 23 ? 61 : 1); precipitation_probability.push(hour === 20 ? 70 : 10);
  }
  const hourly = { utc_offset_seconds: -21600, hourly: { time, temperature_2m, weather_code, precipitation_probability } };
  // 14:30: the 17:00 thunderstorm is before tonight; 18:00 is the coolest hour in the window.
  assert.deepEqual(weather.forecast('tonight', hourly, afternoon), [{ label: 'Tonight', code: 61, low: 18, rain: 70 }]);
  // 21:30: the 20:00 rain chance has passed.
  assert.deepEqual(weather.forecast('tonight', hourly, afternoon + 7 * 3600000), [{ label: 'Tonight', code: 61, low: 21, rain: 10 }]);
  // 02:30 on the 13th: the rest of this night, not the following evening.
  assert.deepEqual(weather.forecast('tonight', hourly, afternoon + 12 * 3600000), [{ label: 'Tonight', code: 1, low: 26, rain: 10 }]);
});
test('incomplete forecast responses yield no days', () => {
  for (const period of ['tomorrow', 'tonight', 'weekend', 'friday']) for (const data of [null, {}, { daily: {}, hourly: {} }, { daily: { time: ['2026-12-12'] }, hourly: { time: [] } }]) {
    assert.deepEqual(weather.forecast(period, data, afternoon), [], period);
  }
});
test('weather requests do not steal reminders, app actions or unrelated questions', () => {
  for (const query of ['remind me to check the weather', 'set a timer for weather', 'open the weather',
    'write a poem about weather', 'what is the time in Tokyo', 'what is weather', 'whats weather', 'how does weather work',
    'what will the weather do this weekend', 'how will weather affect my flight', 'how will the weather affect my commute',
    'what will this weather mean for the game', 'will there be bad weather tomorrow', 'will there be bad weather',
    'is it nice weather on Saturday', 'best jacket for cold weather', 'is it safe to fly in bad weather', 'I love this weather',
    'weather channel', 'the weather channel', 'weather app', 'weather radar', 'my weather widget', 'weather radar tomorrow',
    'do we get nice weather tomorrow', 'can we expect good weather tomorrow', 'any bad weather tomorrow',
    "we're having bad weather tomorrow", 'expecting stormy weather tomorrow', 'bad weather', 'nice weather tomorrow',
    'really cold weather this weekend', 'beach weather tomorrow', 'golf weather on Saturday', 'weather alerts', 'weather news tomorrow',
    'fishing weather tomorrow', 'camping weather this weekend', 'wedding weather Saturday', 'ok weather tomorrow', 'Siri weather tomorrow']) {
    assert.equal(weather.commandPattern.test(query), false, query);
    assert.equal(weather.parse(query), null, query);
  }
});
