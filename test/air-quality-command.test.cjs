const { test } = require('node:test');
const assert = require('node:assert/strict');
const airQuality = require('../lib/air-quality-command');

const local = [
  'air quality', 'aqi', 'my air quality', "what's the air quality", 'what’s the air quality', 'what is the air quality like today',
  'how is the air quality', 'air quality here', 'air quality near me', 'air quality in my area', 'air quality for me',
  'show me the air quality outside', 'check my local air quality', 'air pollution today', 'what is the air quality index',
  'outside air quality', 'outdoors air quality', 'air quality outside today', 'air quality outdoors', 'my area air quality',
  // Forecasts are not offered; "tomorrow" gets the current reading rather than a lookup for a town named Tomorrow.
  'air quality tomorrow', 'tomorrow air quality', 'air quality for tomorrow', 'air quality tonight', 'tonight air quality',
  'this week air quality', 'right now air quality', 'air quality for us',
  // Typed requests often drop the apostrophe.
  'whats the air quality', 'whats the aqi', 'hows the air quality today',
];
// A third element marks a place said before the keyword, which must match the geocoded name exactly.
const cities = [
  ['air quality in Chicago', 'Chicago'], ['air quality for Paris', 'Paris'], ['what’s the air quality like in New Delhi', 'New Delhi'],
  ['aqi in Delhi', 'Delhi'], ['Delhi aqi', 'Delhi', true], ['São Paulo air quality today', 'São Paulo', true], ['air pollution in Beijing', 'Beijing'],
  ['air quality index in St. Louis', 'St. Louis'], ['check the air quality in Washington, DC', 'Washington, DC'],
  ['what is the air quality in Chicago right now', 'Chicago'],
  // A capitalised name after "the" or "my" is a place, unlike "the kitchen" or "my office".
  ['air quality in The Hague', 'The Hague'], ['air quality in the Bronx', 'the Bronx'], ['The Hague air quality', 'The Hague', true],
  ['air quality in My Tho', 'My Tho'],
  ['air quality in Delhi tomorrow', 'Delhi'], ['Delhi air quality tomorrow', 'Delhi', true], ['Salt Lake City air quality', 'Salt Lake City', true],
  ['High Point air quality', 'High Point', true], ['air quality in Ozone', 'Ozone'], ['air quality in London tonight', 'London'],
  ['air quality in Delhi this week', 'Delhi'], ['whats the aqi in Denver', 'Denver'], ['air quality in the US', 'the US'],
];
test('personal and local air quality phrases never become city names', () => {
  for (const phrase of local) for (const punctuation of ['', '?', '!', '.']) {
    const query = '  ' + phrase + punctuation + '  ';
    assert.ok(airQuality.commandPattern.test(query), query);
    assert.deepEqual(airQuality.parse(query), { location: null }, query);
  }
});
test('explicit air quality cities retain spelling, accents and internal punctuation', () => {
  for (const [phrase, location, exact] of cities) for (const punctuation of ['', '?', '!', '.']) {
    assert.ok(airQuality.commandPattern.test(phrase + punctuation), phrase);
    assert.deepEqual(airQuality.parse(phrase + punctuation), exact ? { location, exact } : { location }, phrase);
  }
});
test('an unfinished location asks for a city', () => {
  for (const query of ['air quality in', 'aqi for', "what's the air quality like in?", 'air quality in the']) {
    assert.deepEqual(airQuality.parse(query), { location: '' }, query);
  }
});
test('air quality requests do not steal definitions, advice, reminders or weather', () => {
  for (const query of ['what is air quality', 'what is aqi', 'what’s air pollution', 'air quality monitor', 'improve air quality',
    'indoor air quality', 'why is the air quality bad', 'is the air quality good in Chicago', 'remind me to check the air quality',
    'open air quality', 'search air quality', 'weather in Chicago', 'what is the time in Tokyo',
    // Indoor and personal places are not towns; geocoding them would report a foreign city.
    'air quality at home', 'home air quality', 'office air quality', 'air quality at work', 'car air quality',
    'air quality in my house', 'my home air quality', 'what is the air quality in the office?', 'air quality at work today',
    'room air quality', 'inside air quality', 'air quality indoors', 'air quality in my office', 'air quality in my bedroom',
    'air quality in the kitchen', 'kitchen air quality', 'air quality at school', 'garage air quality', "my car's air quality",
    'the classroom air quality', "what's the air quality in my living room today?", 'air quality in the city', 'the area air quality',
    'air quality at home tomorrow',
    // General questions are not places: a function word or a topic in front of the keyword leaves them to search and AI.
    'effects of air pollution', 'causes of air pollution', 'ways to reduce air pollution', 'tips to improve home air quality',
    'noise and air pollution', 'Chicago weather and air quality', 'plants that improve air quality', 'dangerous air quality',
    'ozone air quality', 'EPA air quality', 'live air quality', 'wildfire smoke air quality', 'real time air quality',
    'whats air quality', 'us aqi', 'US air quality', 'U.S. air quality', 'national park air quality', 'state park air quality',
    'start air quality', 'start aqi', 'launch aqi', 'run air quality', 'EU AQI', 'eu air quality',
    'aqi of 150', 'air quality index of 200', 'air quality in 2024']) {
    assert.equal(airQuality.commandPattern.test(query), false, query);
    assert.equal(airQuality.parse(query), null, query);
  }
});
test('a place before the keyword must be the geocoded name, ignoring case, accents and punctuation', () => {
  for (const [spoken, name] of [['Delhi', 'Delhi'], ['Sao Paulo', 'São Paulo'], ['St. Louis', 'St Louis'], ['the Bronx', 'The Bronx'], ['My Tho', 'Mỹ Tho']]) {
    assert.equal(airQuality.sameName(spoken, name), true, spoken);
  }
  // The geocoder matches by prefix, so these would report a different town.
  for (const [spoken, name] of [['right', 'Rightangle'], ['dangerous', 'Dangerous Park'], ['Bay Area', 'Bay Area Park'], ['whats', 'Whatscombe']]) {
    assert.equal(airQuality.sameName(spoken, name), false, spoken);
  }
});
test('readings are named with the United States AQI bands', () => {
  for (const [index, name] of [[0, 'good'], [50, 'good'], [51, 'moderate'], [100, 'moderate'], [101, 'unhealthy for sensitive groups'],
    [150, 'unhealthy for sensitive groups'], [151, 'unhealthy'], [200, 'unhealthy'], [201, 'very unhealthy'], [300, 'very unhealthy'],
    [301, 'hazardous'], [500, 'hazardous']]) {
    assert.equal(airQuality.category(index), name, String(index));
  }
});
