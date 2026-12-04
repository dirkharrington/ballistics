/** Atmospheric condition presets (S25-11).
 *  Each entry populates altitude, temperature, and pressureHpa in one click.
 *  humidityPercent is intentionally excluded — the user controls it manually.
 */
export const ATMOSPHERIC_PRESETS = [
  { label: 'ISA Sea Level',   altM: 0,    tempC: 15,  pressHpa: 1013.25 },
  { label: 'Denver',          altM: 1609, tempC: 1,   pressHpa: 843     },
  { label: 'Cold Morning',    altM: 0,    tempC: -10, pressHpa: 1013    },
  { label: 'Hot Desert',      altM: 300,  tempC: 40,  pressHpa: 980     },
  { label: 'Mile High + Hot', altM: 1609, tempC: 30,  pressHpa: 843     },
];
