// Airports, airlines, regions and the starter routes.

export const CABINS = ["ECONOMY", "PREMIUM_ECONOMY", "BUSINESS", "FIRST"];
export const CABIN_NAMES = { ECONOMY: "Economy", PREMIUM_ECONOMY: "Premium economy", BUSINESS: "Business", FIRST: "First" };

// [code, city, region]
export const AIRPORTS = [
  ["ATL", "Atlanta", "us"], ["BOS", "Boston", "us"], ["CLT", "Charlotte", "us"], ["ORD", "Chicago", "us"], ["DFW", "Dallas", "us"],
  ["DEN", "Denver", "us"], ["RDU", "Raleigh-Durham", "us"], ["CHA", "Chattanooga", "us"], ["BHM", "Birmingham", "us"],
  ["JAX", "Jacksonville", "us"], ["MYR", "Myrtle Beach", "us"], ["GSP", "Greenville-Spartanburg", "us"], ["ORF", "Norfolk", "us"],
  ["MEM", "Memphis", "us"], ["SDF", "Louisville", "us"], ["FLL", "Fort Lauderdale", "us"], ["SRQ", "Sarasota", "us"],
  ["RSW", "Fort Myers", "us"], ["PBI", "West Palm Beach", "us"], ["BWI", "Baltimore", "us"], ["RIC", "Richmond", "us"],
  ["LGA", "New York LaGuardia", "us"], ["PVD", "Providence", "us"], ["MHT", "Manchester", "us"], ["MDW", "Chicago Midway", "us"],
  ["MKE", "Milwaukee", "us"], ["CLE", "Cleveland", "us"], ["CMH", "Columbus", "us"], ["DAL", "Dallas Love Field", "us"],
  ["HOU", "Houston Hobby", "us"], ["SAT", "San Antonio", "us"], ["COS", "Colorado Springs", "us"], ["TUS", "Tucson", "us"],
  ["SNA", "Orange County", "us"], ["BUR", "Burbank", "us"], ["LGB", "Long Beach", "us"], ["ONT", "Ontario", "us"],
  ["OAK", "Oakland", "us"], ["SJC", "San Jose", "us"], ["SMF", "Sacramento", "us"], ["PDX", "Portland", "us"], ["SAV", "Savannah", "us"], ["CHS", "Charleston", "us"], ["AUS", "Austin", "us"], ["DTW", "Detroit", "us"], ["IAH", "Houston", "us"], ["LAS", "Las Vegas", "us"], ["LAX", "Los Angeles", "us"],
  ["MIA", "Miami", "us"], ["MSP", "Minneapolis", "us"], ["BNA", "Nashville", "us"], ["MSY", "New Orleans", "us"], ["JFK", "New York JFK", "us"],
  ["EWR", "Newark", "us"], ["MCO", "Orlando", "us"], ["PHL", "Philadelphia", "us"], ["PHX", "Phoenix", "us"], ["SAN", "San Diego", "us"],
  ["SFO", "San Francisco", "us"], ["SEA", "Seattle", "us"], ["TPA", "Tampa", "us"], ["DCA", "Washington Reagan", "us"], ["IAD", "Washington Dulles", "us"],
  ["HNL", "Honolulu", "us"], ["OGG", "Maui", "us"], ["ANC", "Anchorage", "us"], ["SJU", "San Juan", "caribbean"],
  ["YYZ", "Toronto", "canada"], ["YUL", "Montreal", "canada"], ["YVR", "Vancouver", "canada"], ["YYC", "Calgary", "canada"],
  ["CUN", "Cancun", "latam"], ["MEX", "Mexico City", "latam"], ["SJO", "San Jose, Costa Rica", "latam"], ["LIR", "Liberia, Costa Rica", "latam"],
  ["NAS", "Nassau", "caribbean"], ["MBJ", "Montego Bay", "caribbean"], ["PUJ", "Punta Cana", "caribbean"], ["AUA", "Aruba", "caribbean"],
  ["BOG", "Bogota", "latam"], ["LIM", "Lima", "latam"], ["GRU", "Sao Paulo", "latam"], ["EZE", "Buenos Aires", "latam"],
  ["LHR", "London", "europe"], ["DUB", "Dublin", "europe"], ["EDI", "Edinburgh", "europe"], ["CDG", "Paris", "europe"], ["AMS", "Amsterdam", "europe"],
  ["FRA", "Frankfurt", "europe"], ["MUC", "Munich", "europe"], ["BER", "Berlin", "europe"], ["ZRH", "Zurich", "europe"], ["FCO", "Rome", "europe"],
  ["MXP", "Milan", "europe"], ["VCE", "Venice", "europe"], ["BCN", "Barcelona", "europe"], ["MAD", "Madrid", "europe"], ["LIS", "Lisbon", "europe"],
  ["ATH", "Athens", "europe"], ["IST", "Istanbul", "europe"], ["CPH", "Copenhagen", "europe"], ["KEF", "Reykjavik", "europe"], ["PRG", "Prague", "europe"],
  ["VIE", "Vienna", "europe"], ["BRU", "Brussels", "europe"], ["NCE", "Nice", "europe"], ["NAP", "Naples", "europe"],
  ["OPO", "Porto", "europe"], ["SVQ", "Seville", "europe"], ["DBV", "Dubrovnik", "europe"], ["SPU", "Split", "europe"], ["MRS", "Marseille", "europe"],
  ["DXB", "Dubai", "middle_east"], ["DOH", "Doha", "middle_east"], ["TLV", "Tel Aviv", "middle_east"], ["CPT", "Cape Town", "africa"],
  ["NRT", "Tokyo Narita", "asia"], ["HND", "Tokyo", "asia"], ["KIX", "Osaka", "asia"], ["ICN", "Seoul", "asia"], ["HKG", "Hong Kong", "asia"],
  ["TPE", "Taipei", "asia"], ["PVG", "Shanghai", "asia"], ["MNL", "Manila", "asia"], ["SGN", "Ho Chi Minh City", "asia"], ["HAN", "Hanoi", "asia"],
  ["BKK", "Bangkok", "asia"], ["SIN", "Singapore", "asia"], ["KUL", "Kuala Lumpur", "asia"], ["DPS", "Bali", "asia"], ["DEL", "Delhi", "asia"],
  ["BOM", "Mumbai", "asia"], ["SYD", "Sydney", "oceania"], ["AKL", "Auckland", "oceania"],
];
import PLACES_DATA from "../../data/places.json";
AIRPORTS.push(...PLACES_DATA.extra_airports);
export const CITY = Object.fromEntries(AIRPORTS.map(([c, n]) => [c, n]));
export const REGION_OF = Object.fromEntries(AIRPORTS.map(([c, , r]) => [c, r]));
export const REGIONS = [
  ["all", "All"], ["europe", "Europe"], ["asia", "Asia"], ["canada", "Canada"],
  ["latam", "Latin America"], ["caribbean", "Caribbean"], ["us", "U.S."], ["other", "Other"],
];
export const regionOf = (code) => {
  const r = REGION_OF[code];
  return ["europe", "asia", "canada", "latam", "caribbean", "us"].includes(r) ? r : "other";
};

export const AIRLINES = [
  ["DL", "Delta"], ["AA", "American"], ["UA", "United"], ["WN", "Southwest"], ["B6", "JetBlue"],
  ["AS", "Alaska"], ["AC", "Air Canada"], ["AF", "Air France"], ["KL", "KLM"], ["VS", "Virgin Atlantic"],
  ["BA", "British Airways"], ["IB", "Iberia"], ["EI", "Aer Lingus"], ["LH", "Lufthansa"], ["LX", "Swiss"],
  ["TK", "Turkish"], ["QR", "Qatar"], ["EK", "Emirates"], ["KE", "Korean Air"], ["NH", "ANA"],
  ["JL", "Japan Airlines"], ["SQ", "Singapore Airlines"], ["CX", "Cathay Pacific"], ["BR", "EVA Air"],
];
// Names for airlines that show up in results but aren't in the picker
const MORE_AIRLINES = {
  OS: "Austrian", SN: "Brussels Airlines", TP: "TAP Portugal", AY: "Finnair", SK: "SAS", AZ: "ITA Airways",
  FI: "Icelandair", LO: "LOT", A3: "Aegean", UX: "Air Europa", VY: "Vueling", WS: "WestJet", F9: "Frontier",
  NK: "Spirit", AM: "Aeromexico", CM: "Copa", AV: "Avianca", LA: "LATAM", CI: "China Airlines", TG: "Thai",
  VN: "Vietnam Airlines", PR: "Philippine Airlines", MH: "Malaysia Airlines", AI: "Air India", CA: "Air China",
  MU: "China Eastern", CZ: "China Southern", OZ: "Asiana", ET: "Ethiopian", MS: "EgyptAir", EY: "Etihad",
  QF: "Qantas", NZ: "Air New Zealand", HA: "Hawaiian", G4: "Allegiant", SY: "Sun Country", Y4: "Volaris",
};
export const AIRLINE_NAME = { ...MORE_AIRLINES, ...Object.fromEntries(AIRLINES) };
export const AIRLINE_CODES = new Set(AIRLINES.map(([c]) => c));
export const airlineName = (c) => AIRLINE_NAME[c] || c;

// Starter routes every new person gets. Keep in sync with DEFAULT_ROUTES in flightwatch/manage.py.
export const DEFAULT_ORIGIN = "ATL";
export const DEFAULT_ROUTES = [
  ...["LHR", "CDG", "FCO", "AMS", "BCN", "MAD", "FRA", "DUB", "LIS", "ATH",
      "MUC", "ZRH", "VIE", "PRG", "CPH", "EDI", "MXP", "IST", "KEF", "BER"].map((d) => [d, 5, 10]),
  ...["YYZ", "YUL", "YVR"].map((d) => [d, 3, 7]),
  ...["HND", "ICN", "HKG", "SIN", "BKK", "TPE", "KIX", "MNL", "SGN", "DEL", "KUL", "PVG"].map((d) => [d, 7, 14]),
];
export const MAX_ROUTES = 60;

// Extra route sets anyone can add with one tap. Keep in sync with ROUTE_PACKS in flightwatch/manage.py.
export const PACKS = {
  beach: { name: "Beach and sun", blurb: "Caribbean, Mexico, Costa Rica and Hawaii", nights: [4, 7],
           dests: ["CUN", "SJU", "PUJ", "MBJ", "NAS", "AUA", "SJO", "LIR", "HNL", "OGG"] },
  europe2: { name: "More of Europe", blurb: "Porto, Seville, Naples, Nice, Croatia and more", nights: [5, 10],
             dests: ["OPO", "SVQ", "NAP", "NCE", "DBV", "SPU", "BRU", "VCE"] },
  us: { name: "U.S. cities", blurb: "West Coast, Vegas, Denver, Boston, New York and Miami", nights: [3, 5],
        dests: ["LAX", "SFO", "SEA", "LAS", "DEN", "BOS", "JFK", "MIA", "SAN"] },
  world: { name: "Farther away", blurb: "Dubai, Cape Town, Sydney, Auckland and South America", nights: [7, 14],
           dests: ["DXB", "CPT", "SYD", "AKL", "LIM", "GRU", "EZE", "BOG", "MEX", "TLV"] },
};

// Airports within driving distance of each home airport, [code, drive hours].
// Keep in sync with flightwatch/nearby.py.
export const NEARBY = {
    ATL: [["CHA", 2], ["BHM", 2.5], ["BNA", 4], ["CLT", 4], ["SAV", 4], ["JAX", 5]],
    SAV: [["CHS", 2], ["JAX", 2], ["ATL", 4]],
    CHS: [["MYR", 1.5], ["SAV", 2], ["CLT", 3.5]],
    CLT: [["GSP", 1.5], ["RDU", 2.5], ["CHS", 3.5], ["ATL", 4]],
    RDU: [["CLT", 2.5], ["ORF", 3], ["IAD", 4]],
    BNA: [["CHA", 2], ["MEM", 3], ["BHM", 3], ["SDF", 3], ["ATL", 4]],
    MCO: [["TPA", 1.5], ["JAX", 2.5], ["FLL", 3], ["MIA", 3.5]],
    TPA: [["SRQ", 1], ["MCO", 1.5], ["RSW", 2], ["MIA", 4]],
    MIA: [["FLL", 0.5], ["PBI", 1.5], ["MCO", 3.5]],
    IAD: [["DCA", 0.5], ["BWI", 1], ["RIC", 2], ["PHL", 3]],
    PHL: [["EWR", 1.5], ["BWI", 1.5], ["JFK", 2]],
    JFK: [["LGA", 0.5], ["EWR", 1], ["PHL", 2], ["BOS", 4]],
    BOS: [["PVD", 1], ["MHT", 1], ["JFK", 4]],
    ORD: [["MDW", 0.5], ["MKE", 1.5], ["DTW", 4.5]],
    DTW: [["CLE", 3], ["CMH", 3], ["ORD", 4.5]],
    MSP: [["MKE", 5]],
    DFW: [["DAL", 0.5], ["AUS", 3], ["IAH", 4]],
    IAH: [["HOU", 0.5], ["AUS", 2.5], ["DFW", 4], ["MSY", 5]],
    AUS: [["SAT", 1.5], ["IAH", 2.5], ["DFW", 3]],
    DEN: [["COS", 1.5]],
    PHX: [["TUS", 2], ["LAS", 4.5]],
    LAS: [["LAX", 4], ["PHX", 4.5]],
    LAX: [["BUR", 0.5], ["LGB", 0.5], ["SNA", 1], ["ONT", 1], ["SAN", 2]],
    SFO: [["OAK", 0.5], ["SJC", 1], ["SMF", 2]],
    SEA: [["PDX", 3], ["YVR", 3]],
}
export const NEARBY_SAVINGS = [100, 150, 200, 300];

// Self sign-up limits
// Home airports people can sign up from. Each one in use adds its own set of routes to
// every check; past 120 routes the checker takes turns, so this can grow safely.
export const SIGNUP_ORIGINS = [
  "ATL", "SAV", "CHS", "CLT", "RDU", "BNA", "MCO", "TPA", "MIA", "IAD", "PHL", "JFK", "BOS",
  "ORD", "DTW", "MSP", "DFW", "IAH", "AUS", "DEN", "PHX", "LAS", "LAX", "SFO", "SEA",
];
export const MAX_USERS = 200;
export const SIGNUPS_PER_IP_PER_DAY = 3;
export const SIGNUPS_PER_DAY = 40;

// Same sale rule as the checker (flightwatch/deals.py)
export const SALE_DROP = 30;
export const MIN_SAVINGS = 0; // no dollar minimum since Dec 12, 2026: 30% off is the bar
