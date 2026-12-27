/** Sample licences for tests, so that every country that is not banned is open for every service. The details are invented. */
export async function openEverywhere() {
  const { run, now } = await import('../src/db.js'), { COUNTRIES, SERVICES, excluded } = await import('../src/markets.js'), all = Object.keys(SERVICES);
  for (const c of COUNTRIES.filter((x) => !excluded(x))) {
    run('INSERT INTO licences(country,region,regulator,number,version,services,valid_from,expires,evidence,recorded_by,recorded) VALUES(?,?,?,?,?,?,?,?,?,?,?)', c, '', 'Sample Regulator', `SAMPLE-${c}`, 1, JSON.stringify(all), '2000-01-01', null, 'https://register.example.test/sample', 1, now());
    for (const s of all) run('INSERT INTO market_services VALUES(?,?,?,?)', c, s, now(), 1);
  }
}
