import assert from "node:assert/strict";
import test from "node:test";

import { buildOverpassQuery, parseOverpassBusinesses } from "../../lib/osm";

test("builds a bounded category query with a strict output cap", () => {
  const query = buildOverpassQuery("hvac", {
    south: 30.1,
    west: -97.9,
    north: 30.5,
    east: -97.5,
  });

  assert.match(query, /\[out:json\]\[timeout:25\]/);
  assert.match(query, /nwr\["craft"="hvac"\]\(30\.1,-97\.9,30\.5,-97\.5\)/);
  assert.match(query, /nwr\["craft"="air_conditioning"\]/);
  assert.match(query, /out center tags 100/);
});

test("keeps independent public websites and ignores directory profiles", () => {
  const parsed = parseOverpassBusinesses({
    elements: [
      {
        type: "node",
        id: 1,
        tags: {
          name: "Alpha Plumbing",
          website: "alpha-plumbing.example",
          phone: "+1 555 0100",
          opening_hours: "Mo-Fr 08:00-17:00",
          "addr:city": "Austin",
          "addr:state": "TX",
        },
      },
      {
        type: "node",
        id: 2,
        tags: { name: "Directory Only", website: "https://facebook.com/directory-only" },
      },
      {
        type: "way",
        id: 3,
        tags: { name: "Beta Plumbing", "contact:website": "https://beta.example/contact" },
      },
      {
        type: "relation",
        id: 4,
        tags: { name: "Duplicate Alpha", website: "https://alpha-plumbing.example" },
      },
      {
        type: "node",
        id: 5,
        tags: { name: "Bad URL", website: "ftp://files.example" },
      },
    ],
  }, "plumbing", "Austin, Texas", 10);

  assert.equal(parsed.matched, 5);
  assert.equal(parsed.businesses.length, 2);
  assert.equal(parsed.businesses[0].name, "Alpha Plumbing");
  assert.equal(parsed.businesses[0].location, "Austin, TX");
  assert.equal(parsed.businesses[0].industry, "Plumbers");
  assert.equal(parsed.businesses[1].website, "https://beta.example/contact");
});
