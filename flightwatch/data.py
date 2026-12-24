"""Small lookups shared with the website (web/src/data.js)."""
# Region of each destination, matching the website's regionOf()
_R = {
    "europe": "GVA INN LHR DUB EDI CDG AMS FRA MUC BER ZRH FCO MXP VCE BCN MAD LIS ATH IST CPH KEF PRG VIE BRU NCE NAP OPO SVQ DBV SPU MRS",
    "asia": "NRT HND KIX ICN HKG TPE PVG MNL SGN HAN BKK SIN KUL DPS DEL BOM",
    "canada": "YYZ YUL YVR YYC",
    "latam": "CUN MEX SJO LIR BOG LIM GRU EZE GUA SAL PTY BZE MDE CTG UIO CUZ SCL GIG MVD LPB ASU",
    "caribbean": "SJU NAS MBJ PUJ AUA",
    "us": "STL MCI IND PIT CVG SLC BZN JAC EGE RNO ATL BOS CLT ORD DFW DEN RDU CHA BHM JAX MYR GSP ORF MEM SDF FLL SRQ RSW PBI BWI RIC LGA PVD MHT MDW MKE CLE CMH "
          "DAL HOU SAT COS TUS SNA BUR LGB ONT OAK SJC SMF PDX SAV CHS AUS DTW IAH LAS LAX MIA MSP BNA MSY JFK EWR MCO "
          "PHL PHX SAN SFO SEA TPA DCA IAD HNL OGG ANC",
}
REGION = {c: r for r, codes in _R.items() for c in codes.split()}


def region_of(code):
    return REGION.get(code, "other")
