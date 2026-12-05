// Groups videos into destinations for the Explore screens.
// Live data can hold the same city with and without a country (for example
// "Kuala Lumpur, Malaysia" and "Kuala Lumpur"), or with different spacing or
// letter case. Those are merged: the city key is trimmed and case-insensitive,
// and videos without a country join the most common country for that city.

export interface Destination {
  city: string;
  country: string;
  /** "City, Country" for display. */
  label: string;
  /** Search text that matches every video in this destination. */
  query: string;
  count: number;
}

interface Located {
  city?: string | null;
  country?: string | null;
}

const tidy = (s?: string | null) => (s ?? '').trim().replace(/\s+/g, ' ');
const keyOf = (s: string) => s.toLowerCase();

function make(city: string, country: string, count: number): Destination {
  return {
    city,
    country,
    label: [city, country].filter(Boolean).join(', '),
    query: city || country,
    count,
  };
}

export function groupDestinations(videos: Located[]): Destination[] {
  const cities = new Map<
    string,
    { city: string; countries: Map<string, { name: string; count: number }>; noCountry: number }
  >();
  const countryOnly = new Map<string, { name: string; count: number }>();

  for (const v of videos) {
    const city = tidy(v.city);
    const country = tidy(v.country);
    if (!city && !country) continue;

    if (!city) {
      const c = countryOnly.get(keyOf(country)) ?? { name: country, count: 0 };
      c.count += 1;
      countryOnly.set(keyOf(country), c);
      continue;
    }

    let entry = cities.get(keyOf(city));
    if (!entry) {
      entry = { city, countries: new Map(), noCountry: 0 };
      cities.set(keyOf(city), entry);
    }
    if (country) {
      const c = entry.countries.get(keyOf(country)) ?? { name: country, count: 0 };
      c.count += 1;
      entry.countries.set(keyOf(country), c);
    } else {
      entry.noCountry += 1;
    }
  }

  const result: Destination[] = [];
  for (const entry of cities.values()) {
    const countries = Array.from(entry.countries.values()).sort((a, b) => b.count - a.count);
    if (countries.length === 0) {
      result.push(make(entry.city, '', entry.noCountry));
      continue;
    }
    countries.forEach((c, i) => {
      result.push(make(entry.city, c.name, c.count + (i === 0 ? entry.noCountry : 0)));
    });
  }
  for (const c of countryOnly.values()) {
    result.push(make('', c.name, c.count));
  }
  return result.sort((a, b) => b.count - a.count);
}
