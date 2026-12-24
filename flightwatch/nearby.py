"""Airports within driving distance of each home airport, with rough drive hours.
Keep in sync with NEARBY in web/src/data.js."""

NEARBY = {
    "ATL": [("CHA", 2), ("BHM", 2.5), ("BNA", 4), ("CLT", 4), ("SAV", 4), ("JAX", 5)],
    "SAV": [("CHS", 2), ("JAX", 2), ("ATL", 4)],
    "CHS": [("MYR", 1.5), ("SAV", 2), ("CLT", 3.5)],
    "CLT": [("GSP", 1.5), ("RDU", 2.5), ("CHS", 3.5), ("ATL", 4)],
    "RDU": [("CLT", 2.5), ("ORF", 3), ("IAD", 4)],
    "BNA": [("CHA", 2), ("MEM", 3), ("BHM", 3), ("SDF", 3), ("ATL", 4)],
    "MCO": [("TPA", 1.5), ("JAX", 2.5), ("FLL", 3), ("MIA", 3.5)],
    "TPA": [("SRQ", 1), ("MCO", 1.5), ("RSW", 2), ("MIA", 4)],
    "MIA": [("FLL", 0.5), ("PBI", 1.5), ("MCO", 3.5)],
    "IAD": [("DCA", 0.5), ("BWI", 1), ("RIC", 2), ("PHL", 3)],
    "PHL": [("EWR", 1.5), ("BWI", 1.5), ("JFK", 2)],
    "JFK": [("LGA", 0.5), ("EWR", 1), ("PHL", 2), ("BOS", 4)],
    "BOS": [("PVD", 1), ("MHT", 1), ("JFK", 4)],
    "ORD": [("MDW", 0.5), ("MKE", 1.5), ("DTW", 4.5)],
    "DTW": [("CLE", 3), ("CMH", 3), ("ORD", 4.5)],
    "MSP": [("MKE", 5)],
    "DFW": [("DAL", 0.5), ("AUS", 3), ("IAH", 4)],
    "IAH": [("HOU", 0.5), ("AUS", 2.5), ("DFW", 4), ("MSY", 5)],
    "AUS": [("SAT", 1.5), ("IAH", 2.5), ("DFW", 3)],
    "DEN": [("COS", 1.5)],
    "PHX": [("TUS", 2), ("LAS", 4.5)],
    "LAS": [("LAX", 4), ("PHX", 4.5)],
    "LAX": [("BUR", 0.5), ("LGB", 0.5), ("SNA", 1), ("ONT", 1), ("SAN", 2)],
    "SFO": [("OAK", 0.5), ("SJC", 1), ("SMF", 2)],
    "SEA": [("PDX", 3), ("YVR", 3)],
    "EWR": [("JFK", 1), ("LGA", 1), ("PHL", 1.5)],
    "LGA": [("JFK", 0.5), ("EWR", 1), ("PHL", 2)],
    "FLL": [("MIA", 0.5), ("PBI", 1), ("RSW", 2)],
    "SAN": [("SNA", 1.5), ("LAX", 2)],
    "BWI": [("DCA", 1), ("IAD", 1), ("PHL", 2)],
    "DCA": [("IAD", 0.5), ("BWI", 1), ("RIC", 2)],
    "MDW": [("ORD", 0.5), ("MKE", 1.5)],
    "PDX": [("SEA", 3)],
    "STL": [("IND", 4), ("MCI", 4)],
    "MCI": [("STL", 4)],
    "IND": [("CVG", 2), ("SDF", 2), ("CMH", 3), ("ORD", 3.5)],
    "PIT": [("CLE", 2), ("CMH", 3)],
    "CVG": [("SDF", 1.5), ("IND", 2), ("CMH", 2)],
}


def drive_hours(home, other):
    for code, hours in NEARBY.get(home, []):
        if code == other:
            return hours
    return None


def parse(value):
    return [c.strip().upper() for c in (value or "").split(",") if c.strip()]
