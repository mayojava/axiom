import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openingToSay } from '../src/lib/voice/say'

// The signs the voice would read out, or misread.
//
// Kokoro reads a sign it has no word for by its name: "twelve asterisk twelve", "tilde five
// hours", "go right arrow next", "sure, smiling face with smiling eyes". Others it passes over
// without a sound, and the meaning goes with them: "-5°C" loses its number, "<5 minutes" is
// "five minutes", "3-5 days" is "three five days". None of that is said.

test('a star between two things, one of them a number, is said as "times"', () => {
  assert.equal(openingToSay('12 * 12 = 144.'), '12 times 12 = 144.')
  assert.equal(openingToSay('Set max_tokens and top_p, then 3 * 4 * 5 is 60.'), 'Set max_tokens and top_p, then 3 times 4 times 5 is 60.')
  assert.equal(openingToSay('2*3 is 6, and 50% * 2 is 100%.'), '2 times 3 is 6, and 50% times 2 is 100%.')
  assert.equal(openingToSay('It is 2 * (3 + 4), or 5 * x.'), 'It is 2 times (3 + 4), or 5 times x.')
  assert.equal(openingToSay('(3 + 4) * 2 is 14, and 5 * $3 is $15.'), '(3 + 4) times 2 is 14, and 5 times $3 is $15.')
})

test('two stars between numbers are a power, not bold marks', () => {
  assert.equal(openingToSay('2**10 is 1024.'), '2 to the power of 10 is 1024.')
  assert.equal(openingToSay('2 ** 10 is 1024.'), '2 to the power of 10 is 1024.')
  assert.equal(openingToSay('It grew **5** 10 years running.'), 'It grew 5 10 years running.', 'the end of a bold number is not a power')
})

test('any other star is left out', () => {
  assert.equal(openingToSay('It costs $5* a month.'), 'It costs $5 a month.', 'a star after a number that marks a note is not "times"')
  assert.equal(openingToSay('See the note* below.'), 'See the note below.')
  assert.equal(openingToSay('Rated ***** by all.'), 'Rated by all.')
  assert.equal(openingToSay('Options: * one * two.'), 'Options: one two.')
  assert.equal(openingToSay('The area is a*b.'), 'The area is a b.')
  assert.equal(openingToSay('Pass *args and **kwargs on.'), 'Pass args and kwargs on.')
})

test('a backslash is never said', () => {
  assert.equal(openingToSay('Use \\*args here.'), 'Use args here.')
  assert.equal(openingToSay('A \\_literal\\_ underscore.'), 'A literal underscore.')
  assert.equal(openingToSay('It is 2 \\* 3, and \\#1 today.'), 'It is 2 times 3, and #1 today.')
  assert.equal(openingToSay('Open C:\\Users\\me, or `D:\\temp`, now.'), 'Open C: Users me, or D: temp, now.')
})

test('a tilde between two numbers or amounts is said as "to"', () => {
  assert.equal(openingToSay('It takes 5~10 minutes.'), 'It takes 5 to 10 minutes.')
  assert.equal(openingToSay('It costs $5 ~ $10, or 5%~10% more, or ₦500~₦900.'), 'It costs $5 to $10, or 5% to 10% more, or 500 naira to 900 naira.')
  assert.equal(openingToSay('It takes 5 hours, ~10 with stops.'), 'It takes 5 hours, about 10 with stops.', 'a tilde after a comma starts a new figure')
})

test('a tilde before a number or an amount is said as "about", and any other is left out', () => {
  assert.equal(openingToSay('It takes ~5 hours.'), 'It takes about 5 hours.')
  assert.equal(openingToSay('It costs ~$5 a day (~ 150 a month), or ~₦7,500.'), 'It costs about $5 a day (about 150 a month), or about 7,500 naira.')
  assert.equal(openingToSay('~5 hours, at most.'), 'about 5 hours, at most.')
  assert.equal(openingToSay('About ~5 hours.'), 'About 5 hours.', '"about" is not said twice')
  assert.equal(openingToSay('Open ~/notes, where A ~ B, x~y and v~2.'), 'Open notes, where A B, x y and v 2.')
})

test('an arrow between two things is said as "to", and any other is left out', () => {
  assert.equal(openingToSay('Go → next.'), 'Go to next.')
  assert.equal(openingToSay('Lagos→Abuja takes an hour.'), 'Lagos to Abuja takes an hour.')
  assert.equal(openingToSay('Open Settings ➡️ Privacy, then it went 5% → 7%.'), 'Open Settings to Privacy, then it went 5% to 7%.')
  assert.equal(openingToSay('Switch "Auto" → "Manual", and it rose from $5 → $7.'), 'Switch "Auto" to "Manual", and it rose from $5 to $7.')
  assert.equal(openingToSay('→ Next is the price, see below →.'), 'Next is the price, see below.')
  assert.equal(openingToSay('It is done. → Next is the price.'), 'It is done. Next is the price.', 'an arrow that opens a sentence points, and joins nothing')
  assert.equal(openingToSay('Prices ↑ and costs ↓, so A ↔ B and C ← D.'), 'Prices and costs, so A B and C D.')
})

test('an amount in naira is said as the number, then "naira"', () => {
  assert.equal(openingToSay('It costs ₦5,000.'), 'It costs 5,000 naira.')
  assert.equal(openingToSay('It costs ₦1,500.50, or ₦ 900 a litre.'), 'It costs 1,500.50 naira, or 900 naira a litre.')
  assert.equal(openingToSay('The budget is ₦5 million, up from ₦4,500,000.'), 'The budget is 5 million naira, up from 4,500,000 naira.')
  assert.equal(openingToSay('It sold for ₦2.5m, then ₦500k, then ₦1.2bn.'), 'It sold for 2.5 million naira, then 500 thousand naira, then 1.2 billion naira.')
  assert.equal(openingToSay('The budget is ₦28.7trn, with ₦2b for roads.'), 'The budget is 28.7 trillion naira, with 2 billion naira for roads.')
  assert.equal(openingToSay('Add ₦5 more, about ~₦20.'), 'Add 5 naira more, about 20 naira.', 'the word after an amount is not taken for "million"')
  assert.equal(openingToSay('The ₦ fell.'), 'The naira fell.')
})

test('emoji and other picture signs are left out', () => {
  assert.equal(openingToSay('Sure! 😊 It works.'), 'Sure! It works.')
  assert.equal(openingToSay('✅ Done, and it failed ❌ twice.'), 'Done, and it failed twice.')
  assert.equal(openingToSay('Nigeria 🇳🇬 won 2-1 🎉.'), 'Nigeria won 2-1.')
  assert.equal(openingToSay('Well done 👍🏽 team 👨‍👩‍👧 today, press 1️⃣ now.'), 'Well done team today, press 1 now.', 'a skin tone, a joined family and a keycap')
  const england = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'
  assert.equal(openingToSay(`England ${england} won.`), 'England won.', 'a flag spelled with hidden letters')
  assert.equal(openingToSay('Kokoro™ is here ● now ▶ © 2026.'), 'Kokoro is here now 2026.')
  assert.equal(openingToSay('It is done ✔\uFE0E now.'), 'It is done now.', 'a tick drawn as text, with the hidden mark that says so')
})

test('a sign that is not a picture is kept', () => {
  assert.equal(openingToSay('It is 29°C today.'), 'It is 29°C today.', 'the voice has a word for the degree sign')
  assert.equal(openingToSay('Take exit Ⓐ, item № 7.'), 'Take exit Ⓐ, item № 7.')
})

// ---------- slashes ----------

test('a slash after an amount or a measure is said as "per"', () => {
  assert.equal(openingToSay('It is 15 km/h now.'), 'It is 15 kilometres per hour now.')
  assert.equal(openingToSay('The wind is 5 m/s, gusting to 12 m/s.'), 'The wind is 5 metres per second, gusting to 12 metres per second.')
  assert.equal(openingToSay('It costs $5/month, £1.50/hr or ₦900/litre.'), 'It costs $5 per month, £1.50 per hour or 900 naira per litre.')
  assert.equal(openingToSay('It sells at $2/sachet, or $5m/year in all.'), 'It sells at $2 per sachet, or $5 million per year in all.', 'after an amount of money, whatever the word')
  assert.equal(openingToSay('The naira closed at ₦1,535/$ today, or N1,540/$1, and €1/£0.85.'), 'The naira closed at 1,535 naira per dollar today, or 1,540 naira per $1, and €1 per £0.85.')
  assert.equal(openingToSay('It is $5/user/month, and land goes for ₦5m/plot or $2M/plot.'), 'It is $5 per user per month, and land goes for 5 million naira per plot or $2 million per plot.')
  assert.equal(openingToSay('It makes 3 requests/second, 10/day and 5%/year.'), 'It makes 3 requests per second, 10 per day and 5% per year.')
  assert.equal(openingToSay('The limit is in km/h, and it does 12 km/L.'), 'The limit is in kilometres per hour, and it does 12 kilometres per litre.')
  assert.equal(openingToSay('It is measured in m/s.'), 'It is measured in metres per second.')
  assert.equal(openingToSay('It falls at 9.8 m/s², under 22 kg/m2.'), 'It falls at 9.8 metres per second squared, under 22 kilograms per metre squared.')
  assert.equal(openingToSay('Cable is $2/m, and water is 1,000 kg/m³.'), 'Cable is $2 per m, and water is 1,000 kilograms per metre cubed.', '"per m" may be a metre or a month')
})

test('a slash between two choices is not "per", even when the first ends in a number', () => {
  assert.equal(openingToSay('Use Windows 10/Linux, 5 yes/no questions, or the month/year.'), 'Use Windows 10 Linux, 5 yes no questions, or the month year.')
  assert.equal(openingToSay('It comes in 3 s/m/l sizes, in the Q4/year totals.'), 'It comes in 3 s m l sizes, in the Q4 year totals.')
})

test('a slash between two numbers is said for what it means, where that is plain', () => {
  assert.equal(openingToSay('Rated 4.5/5, then 8/10, then 85/100.'), 'Rated 4.5 out of 5, then 8 out of 10, then 85 out of 100.')
  assert.equal(openingToSay('It scored 3.8/4, and is rated 8 / 10.'), 'It scored 3.8 out of 4, and is rated 8 out of 10.', 'with a decimal point, out of anything; and with spaces round the slash')
  assert.equal(openingToSay('Her pain is 7/10 today, and it got 4/5 from 9/10 critics.'), 'Her pain is 7 out of 10 today, and it got 4 out of 5 from 9 out of 10 critics.')
  assert.equal(openingToSay('It holds 4/5 stars.'), 'It holds 4 out of 5 stars.', 'what comes after shows a mark too')
  assert.equal(openingToSay('Rated 8/10 by critics. My verdict: 9/10.'), 'Rated 8 out of 10 by critics. My verdict: 9 out of 10.', 'at the start of a sentence, and with no word before it')
  assert.equal(openingToSay('Add 1/2 cup of milk, 3/4 cup of flour and 1 1/2 spoons of salt.'), 'Add one half cup of milk, three quarters cup of flour and 1 and one half spoons of salt.')
  assert.equal(openingToSay('About 1/3 agree, 2/3 do not, and 1/4 left.'), 'About one third agree, two thirds do not, and one quarter left.')
  assert.equal(openingToSay('Bake 2 1/2 dozen.'), 'Bake 2 and one half dozen.', 'after a whole number')
  assert.equal(openingToSay('It lost 2/3 of its value, so pour 1/2 the milk in, at -1/2 a degree.'), 'It lost two thirds of its value, so pour one half the milk in, at minus one half a degree.')
})

test('two numbers that are not plainly a part or a mark are left as they are', () => {
  assert.equal(openingToSay('Part 1/2 covers it, in a phase 2/3 trial of HIV-1/2.'), 'Part 1 2 covers it, in a phase 2 3 trial of HIV-1 2.', 'after a word that numbers things')
  assert.equal(openingToSay('Page 1/2 of the report is done.'), 'Page 1 2 of the report is done.')
  assert.equal(openingToSay('It supports 2.4/5 GHz, with Python 3.11/3.12.'), 'It supports 2.4 5 GHz, with Python 3.11 3.12.', 'two sizes, and two versions')
  assert.equal(openingToSay('It works on Windows 8/10 and PlayStation 4/5, for Year 9/10 students.'), 'It works on Windows 8 10 and PlayStation 4 5, for Year 9 10 students.', 'after a name or a label, two of them')
  assert.equal(openingToSay('Pick option 4/5, on pages 4/5.'), 'Pick option 4 5, on pages 4 5.')
  assert.equal(openingToSay('It is 10 / 4 here, on Windows 10 / 11, in sizes 2 / 5 / 10.'), 'It is 10 4 here, on Windows 10 11, in sizes 2 5 10.', 'with spaces round the slash, and one of three')
  assert.equal(openingToSay('It runs well with a PS4/5, and use a 3/4in pipe.'), 'It runs well with a PS4 5, and use a 3 4in pipe.', 'part of a name, and joined to a word')
  assert.equal(openingToSay('It is 1/2.5x the size, or 3/4,000ths of it, with 2.4/5.0GHz.'), 'It is 1 2.5x the size, or 3 4,000ths of it, with 2.4 5.0GHz.', 'a figure is never cut short to make a part of it')
  assert.equal(openingToSay('It is due on 9/10, or 1/2/2026, or 3/5/10.'), 'It is due on 9 10, or 1 2 2026, or 3 5 10.', 'a date')
  assert.equal(openingToSay('On 4/5 it rained.'), 'On 4 5 it rained.')
  assert.equal(openingToSay('His blood pressure is 150/100, on the block 100.64.0.0/10, for a $1/2 bet.'), 'His blood pressure is 150 100, on the block 100.64.0.0 10, for a $1 2 bet.')
})

test('in a sum, a slash is said as "divided by" and a hyphen as "minus"', () => {
  assert.equal(openingToSay('10 / 2 = 5, and 10/2 + 1 = 6.'), '10 divided by 2 = 5, and 10 divided by 2 + 1 = 6.')
  assert.equal(openingToSay('10 - 3 = 7, and 10-3-2 = 5, and 9 – 4 = 5.'), '10 minus 3 = 7, and 10 minus 3 minus 2 = 5, and 9 minus 4 = 5.')
  assert.equal(openingToSay('So 10 - 2 * 3 = 4, and $5 - $3 = $2.'), 'So 10 minus 2 times 3 = 4, and $5 minus $3 = $2.')
  assert.equal(openingToSay('So (10 - 3) * 2 = 14, and 10 - (3 + 2) = 5, and 50% - 20% = 30%.'), 'So (10 minus 3) times 2 = 14, and 10 minus (3 + 2) = 5, and 50% minus 20% = 30%.')
  assert.equal(openingToSay('1/2 = 0.5.'), '1 divided by 2 = 0.5.')
  assert.equal(openingToSay('A score of 3-5 = low risk, and 9/10 = great.'), 'A score of 3-5 = low risk, and 9 out of 10 = great.', 'a sum comes to a figure')
  assert.equal(openingToSay('It ran 2019–2024 = 5 years.'), 'It ran 2019 to 2024 = 5 years.', 'the longer dash is "minus" only with spaces round it')
})

test('any other slash is left out', () => {
  assert.equal(openingToSay('Use and/or here, where A / B is the choice.'), 'Use and or here, where A B is the choice.')
  assert.equal(openingToSay('Open 24/7, a 50/50 split, on 9/11, due 12/18/2026.'), 'Open 24 7, a 50 50 split, on 9 11, due 12 18 2026.', 'the numbers are read as they were, without the sign')
  assert.equal(openingToSay('A waltz is in 3/4 time, not 4/4.'), 'A waltz is in 3 4 time, not 4 4.', 'a time in music is two numbers, not three quarters')
  assert.equal(openingToSay('Call `/api/v1/users` in src/lib/say.ts.'), 'Call api v1 users in src lib say.ts.')
})

// ---------- dashes ----------

test('a dash between two figures that are plainly a range is said as "to"', () => {
  assert.equal(openingToSay('It takes 3–5 days.'), 'It takes 3 to 5 days.')
  assert.equal(openingToSay('It takes 3-5 business days.'), 'It takes 3 to 5 business days.')
  assert.equal(openingToSay('It costs $5–$10, or £5-10, or ₦500–₦1,000.'), 'It costs $5 to $10, or £5 to £10, or 500 naira to 1,000 naira.')
  assert.equal(openingToSay('It costs $5 – $10, or 5% - 10% more, from 2019 – 2024.'), 'It costs $5 to $10, or 5% to 10% more, from 2019 to 2024.', 'with spaces round the dash, when the figures themselves show it')
  assert.equal(openingToSay('It costs $5 -$10.'), 'It costs $5 to $10.', 'read as a range before the dash can be "minus"')
  assert.equal(openingToSay('It rose 5-10%, then 10%–15%.'), 'It rose 5 to 10%, then 10% to 15%.')
  assert.equal(openingToSay('It is worth $5–10 million, or $1-2bn.'), 'It is worth $5 million to $10 million, or $1 billion to $2 billion.')
  assert.equal(openingToSay('It raised $5m-$10m.'), 'It raised $5 million to $10 million.')
  assert.equal(openingToSay('It costs $500k–$1m, or $5M-$10M, or $1-2B.'), 'It costs $500 thousand to $1 million, or $5 million to $10 million, or $1 billion to $2 billion.', 'the size counts: 500 thousand is less than 1 million')
  assert.equal(openingToSay('It fell $2m-$500k.'), 'It fell $2 million-$500 thousand.', 'and 2 million is not less than 500 thousand')
  assert.equal(openingToSay('From 1990–1995 it grew, and again in 2019-2024.'), 'From 1990 to 1995 it grew, and again in 2019 to 2024.')
  assert.equal(openingToSay('It is 25–30°C there, 3-5 km away.'), 'It is 25 to 30°C there, 3 to 5 kilometres away.')
  assert.equal(openingToSay('Do it 2-3 times a week, for 1.5–2 hours.'), 'Do it 2 to 3 times a week, for 1.5 to 2 hours.')
  assert.equal(openingToSay('It has 5-10 million users, and costs $5-10 more.'), 'It has 5 to 10 million users, and costs $5 to $10 more.')
  assert.equal(openingToSay('It is 20-25 degrees, up 5-10 percent, for 500-900 naira or 5-10 dollars.'), 'It is 20 to 25 degrees, up 5 to 10 percent, for 500 to 900 naira or 5 to 10 dollars.')
  assert.equal(openingToSay('It is -5-10°C there.'), 'It is minus 5 to 10°C there.', 'from below nothing')
  assert.equal(openingToSay('Take 2-3 tablets, drink 8-10 glasses of water, rest 5-10 mins, and write 2-3 sentences.'), 'Take 2 to 3 tablets, drink 8 to 10 glasses of water, rest 5 to 10 mins, and write 2 to 3 sentences.')
})

test('a score, a date and a number with a dash in it are not ranges', () => {
  const same = (text: string) => assert.equal(openingToSay(text), text)
  same('Arsenal won 3-1, then lost 1–2 at home.')
  same('It was Arsenal 1-2 Chelsea, after a 2-2 draw.')
  same('They won 3-1 days ago.')
  same('He was 1-2 sets down, and 0-1 points behind.')
  same('It ends on 2026-12-18, in the 2024-25 season.')
  same('Call 555-2024 about the 737-800.')
  same('The code is 1234-5678, for the model X2-5 days old.')
  same('Step 2 – 5 minutes of rest, then phase 1 - 6 weeks.') // a dash with spaces round it may be a pause
})

test('a hyphen right before a figure is said as "minus"', () => {
  assert.equal(openingToSay('It is -5°C in Moscow.'), 'It is minus 5°C in Moscow.')
  assert.equal(openingToSay('It fell to -3, a change of -2.5% (-$40).'), 'It fell to minus 3, a change of minus 2.5% (minus $40).')
  assert.equal(openingToSay('-5 is the low, and –8 the record.'), 'minus 5 is the low, and minus 8 the record.')
  assert.equal(openingToSay('Lows of -5–-3°C are due.'), 'Lows of minus 5–minus 3°C are due.')
  assert.equal(openingToSay('So x=-2 here, and it is −5°C in Oslo.'), 'So x=minus 2 here, and it is minus 5°C in Oslo.')
  assert.equal(openingToSay('It read 3 -5°C overnight.'), 'It read 3 minus 5°C overnight.', 'a dash with a space on one side only is not a range')
  assert.equal(openingToSay('It is a 5-star plan - 3 years old, well-known.'), 'It is a 5-star plan - 3 years old, well-known.')
})

// ---------- less than, more than, to the power of ----------

test('"<" and ">" before a figure are said as "less than" and "more than"', () => {
  assert.equal(openingToSay('It takes <5 minutes and costs >$100.'), 'It takes less than 5 minutes and costs more than $100.')
  assert.equal(openingToSay('It is >50% done (<₦500 left).'), 'It is more than 50% done (less than 500 naira left).')
  assert.equal(openingToSay('So x > 5 while p < 0.05.'), 'So x greater than 5 while p less than 0.05.', 'set apart from the figure, it is the sign of a comparison')
  assert.equal(openingToSay('Here 5 > 3, 3<5 and 9>8, so 60% > 40%.'), 'Here 5 is greater than 3, 3 is less than 5 and 9 is greater than 8, so 60% is greater than 40%.', 'between two figures it compares them')
  assert.equal(openingToSay('It is <1/2 full, and stays > -5°C at x < -2.'), 'It is less than one half full, and stays greater than minus 5°C at x less than minus 2.', 'before a part, and before a figure below nothing')
  assert.equal(openingToSay('<5 minutes is enough.'), 'less than 5 minutes is enough.')
  assert.equal(openingToSay('Go -> 5 Main Street, where a<b.'), 'Go -> 5 Main Street, where a<b.')
  assert.equal(openingToSay('Go to Settings > Privacy, where a <= b.'), 'Go to Settings > Privacy, where a <= b.', 'only before a figure')
})

test('a caret between two things is said as a power', () => {
  assert.equal(openingToSay('2^10 is 1024, and x^2 is small.'), '2 to the power of 10 is 1024, and x to the power of 2 is small.')
  assert.equal(openingToSay('It is 10^-3 of that.'), 'It is 10 to the power of minus 3 of that.')
  assert.equal(openingToSay('It is marked 5^ in the table, so press ^C.'), 'It is marked 5^ in the table, so press ^C.')
})

// ---------- money ----------

test('an amount in a currency the voice has no word for is said as the number, then its name', () => {
  assert.equal(openingToSay('It costs ¥500, ₹1,200 or ₵50.'), 'It costs 500 yen, 1,200 rupees or 50 cedis.')
  assert.equal(openingToSay('It costs ₹1 a call, ₩5m in all, ₽300 a day.'), 'It costs 1 rupee a call, 5 million won in all, 300 roubles a day.')
  assert.equal(openingToSay('It raised ₹1bn.'), 'It raised 1 billion rupees.')
  assert.equal(openingToSay('The ¥ rose, and the ₹ fell.'), 'The yen rose, and the rupee fell.')
})

test('naira written with a plain N, or with its code, is said as naira when a figure shows it is money', () => {
  assert.equal(openingToSay('It costs N5,000, up from N4,500.50.'), 'It costs 5,000 naira, up from 4,500.50 naira.')
  assert.equal(openingToSay('A N2.5bn market, worth N3 trillion, at N1,500/litre.'), 'A 2.5 billion naira market, worth 3 trillion naira, at 1,500 naira per litre.')
  assert.equal(openingToSay('A N5M grant and N2.5BN in bonds.'), 'A 5 million naira grant and 2.5 billion naira in bonds.')
  assert.equal(openingToSay('Wear an N95 mask on the N1, with 5G.'), 'Wear an N95 mask on the N1, with 5G.')
  assert.equal(openingToSay('It costs NGN5,000, or NGN 2.5 million.'), 'It costs 5,000 naira, or 2.5 million naira.', 'the code for naira, before a figure')
  assert.equal(openingToSay('The NGN fell, and it costs MXN5,000.'), 'The NGN fell, and it costs MXN5,000.', 'the code alone is left, and the end of another code is not the sign for naira')
})

test('"US$" is said as dollars', () => {
  assert.equal(openingToSay('It costs US$5 a month.'), 'It costs $5 a month.')
})

test('the letter after an amount in dollars, pounds or euros is said as its size', () => {
  assert.equal(openingToSay('It sold for $5m, then £2.5 bn, then €500k.'), 'It sold for $5 million, then £2.5 billion, then €500 thousand.')
  assert.equal(openingToSay('It raised $1.2B and $3tn, at $5M a year.'), 'It raised $1.2 billion and $3 trillion, at $5 million a year.')
  assert.equal(openingToSay('It made $7mn, or ₦9mn, or $5-10mn.'), 'It made $7 million, or 9 million naira, or $5 million to $10 million.')
  assert.equal(openingToSay('It costs $5 more, or $5 back.'), 'It costs $5 more, or $5 back.', 'the word after an amount is not taken for a size')
})

// ---------- units ----------

test('a short unit after a figure is said as its word', () => {
  assert.equal(openingToSay('It is 5 km away, 1 km wide and 0.5 km deep.'), 'It is 5 kilometres away, 1 kilometre wide and 0.5 kilometres deep.')
  assert.equal(openingToSay('It is 3 cm long and 4mm thick, with 5 mg in 6 mL.'), 'It is 3 centimetres long and 4 millimetres thick, with 5 milligrams in 6 millilitres.')
  assert.equal(openingToSay('A 50kg bag, a 5 km run with the 35-mm lens, and an 8 hr shift.'), 'A 50 kilogram bag, a 5 kilometre run with the 35 millimetre lens, and an 8 hour shift.', 'where it describes a thing, it is said as one')
  assert.equal(openingToSay('In Ghana 5 km is far.'), 'In Ghana 5 kilometres is far.', 'the end of a word is not "a"')
  assert.equal(openingToSay('It takes 2 hrs, not 1 hr, for 5 yrs or 3 wks or 2 mos.'), 'It takes 2 hours, not 1 hour, for 5 years or 3 weeks or 2 months.')
  assert.equal(openingToSay('He is 6 ft tall, 10 mi away, with 1 lb and 5 oz.'), 'He is 6 feet tall, 10 miles away, with 1 pound and 5 ounces.')
  assert.equal(openingToSay('The flat is 85 m², the tank 3 m3, the farm 1,200 km².'), 'The flat is 85 square metres, the tank 3 cubic metres, the farm 1,200 square kilometres.')
  assert.equal(openingToSay('It runs at 60 km per hour, or 5 m per s.'), 'It runs at 60 kilometres per hour, or 5 metres per second.')
})

test('a letter that may not be a unit is left as it is', () => {
  const same = (text: string) => assert.equal(openingToSay(text), text)
  same('It has 5 m of rope and 5G data, for 5 min.')
  same('It has 2 HR staff and 5 ML models, as per se.')
  same('It reads 120 mmHg.')
  same('It is one gift per person.')
})
