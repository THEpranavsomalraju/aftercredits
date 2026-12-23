# Writes truth.json from the short notes below. One line per film:
#   Title | year | Wikidata id | TMDB id | premiere | awards
# premiere is "date place-word" (the word must be in the place we show), "none" (we must show none),
# or "?" (not checked). awards are "KEY W|N year [Person; Person]" separated by " / ".
import json

AWARDS = {
    "PALME": "Palme d'Or", "GLION": "Golden Lion", "GBEAR": "Golden Bear",
    "SUND": "Grand Jury Prize, Sundance Film Festival",
    "TIFF": "People's Choice Award, Toronto International Film Festival",
    "CANNES-DIR": "Best Director, Cannes Film Festival", "CANNES-ACTOR": "Best Actor, Cannes Film Festival",
    "CANNES-ACTRESS": "Best Actress, Cannes Film Festival",
    "VOLPI-ACTRESS": "Volpi Cup for Best Actress", "VOLPI-ACTOR": "Volpi Cup for Best Actor",
    "BERLIN-DIR": "Silver Bear for Best Director", "BERLIN-ACTOR": "Silver Bear for Best Actor",
    "BERLIN-ACTRESS": "Silver Bear for Best Actress",
    "AA-PIC": "Academy Award for Best Picture", "AA-DIR": "Academy Award for Best Director",
    "AA-ACTOR": "Academy Award for Best Actor", "AA-ACTRESS": "Academy Award for Best Actress",
    "AA-SACTOR": "Academy Award for Best Supporting Actor", "AA-SACTRESS": "Academy Award for Best Supporting Actress",
    "AA-OSP": "Academy Award for Best Original Screenplay", "AA-ASP": "Academy Award for Best Adapted Screenplay",
    "AA-INTL": "Academy Award for Best International Feature Film", "AA-ANIM": "Academy Award for Best Animated Feature",
    "AA-HON": "Academy Honorary Award",
    "BAFTA-FILM": "BAFTA Award for Best Film", "CESAR-FILM": "César Award for Best Film",
    "GG-DRAMA": "Golden Globe for Best Motion Picture, Drama",
    "GG-MC": "Golden Globe for Best Motion Picture, Musical or Comedy",
    "GG-DIR": "Golden Globe for Best Director",
    "GG-ACTOR-D": "Golden Globe for Best Actor, Drama", "GG-ACTRESS-D": "Golden Globe for Best Actress, Drama",
    "GG-ACTOR-MC": "Golden Globe for Best Actor, Musical or Comedy",
    "GG-ACTRESS-MC": "Golden Globe for Best Actress, Musical or Comedy",
    "GG-SACTOR": "Golden Globe for Best Supporting Actor", "GG-SACTRESS": "Golden Globe for Best Supporting Actress",
}
# For these, only a win is checked. Being "nominated" for a festival's prize only means the film was in competition.
WINS_ONLY = ["PALME", "GLION", "GBEAR", "SUND", "TIFF", "CANNES-DIR", "CANNES-ACTOR", "CANNES-ACTRESS",
             "VOLPI-ACTRESS", "VOLPI-ACTOR", "BERLIN-DIR", "BERLIN-ACTOR", "BERLIN-ACTRESS", "AA-HON"]

FILMS = """
Parasite | 2019 | Q61448040 | 496243 | 2019-05-21 cannes | PALME W 2019 / AA-PIC W 2020 / AA-DIR W 2020 Bong Joon-ho / AA-OSP W 2020 Bong Joon-ho; Han Jin-won / AA-INTL W 2020 / BAFTA-FILM N 2020 / GG-DIR N 2020 Bong Joon-ho
Anatomy of a Fall | 2023 | Q117037697 | 915935 | 2023-05-21 cannes | PALME W 2023 / AA-PIC N 2024 / AA-DIR N 2024 Justine Triet / AA-ACTRESS N 2024 Sandra Hüller / AA-OSP W 2024 Justine Triet; Arthur Harari / BAFTA-FILM N 2024 / CESAR-FILM W 2024 / GG-DRAMA N 2024 / GG-ACTRESS-D N 2024 Sandra Hüller
The Umbrellas of Cherbourg | 1964 | Q163868 | 5967 | ? | PALME W 1964 / AA-INTL N 1965 / AA-OSP N 1966 Jacques Demy
Taxi Driver | 1976 | Q47221 | 103 | 1976-02-08 new york | PALME W 1976 / AA-PIC N 1977 / AA-ACTOR N 1977 Robert De Niro / AA-SACTRESS N 1977 Jodie Foster / BAFTA-FILM N 1977 / GG-ACTOR-D N 1977 Robert De Niro
Paris, Texas | 1984 | Q160946 | 655 | 1984-05-19 cannes | PALME W 1984 / BAFTA-FILM N 1985
Amour | 2012 | Q637820 | 86837 | 2012-05-20 cannes | PALME W 2012 / AA-PIC N 2013 / AA-DIR N 2013 Michael Haneke / AA-ACTRESS N 2013 Emmanuelle Riva / AA-OSP N 2013 Michael Haneke / AA-INTL W 2013 / CESAR-FILM W 2013
Rashomon | 1950 | Q135465 | 548 | ? | GLION W 1951 / AA-HON W 1952 / BAFTA-FILM N 1953
Roma | 2018 | Q27959455 | 426426 | 2018-08-30 venice | GLION W 2018 / AA-PIC N 2019 / AA-DIR W 2019 Alfonso Cuarón / AA-ACTRESS N 2019 Yalitza Aparicio / AA-SACTRESS N 2019 Marina de Tavira / AA-OSP N 2019 Alfonso Cuarón / AA-INTL W 2019 / BAFTA-FILM W 2019 / GG-DIR W 2019 Alfonso Cuarón
Nomadland | 2020 | Q61740820 | 581734 | 2020-09-11 venice | GLION W 2020 / TIFF W 2020 / AA-PIC W 2021 / AA-DIR W 2021 Chloé Zhao / AA-ACTRESS W 2021 Frances McDormand / AA-ASP N 2021 Chloé Zhao / BAFTA-FILM W 2021 / GG-DRAMA W 2021 / GG-DIR W 2021 Chloé Zhao / GG-ACTRESS-D N 2021 Frances McDormand
Spirited Away | 2001 | Q155653 | 129 | none | GBEAR W 2002 / AA-ANIM W 2003
A Separation | 2011 | Q640561 | 60243 | ? | GBEAR W 2011 / BERLIN-ACTRESS W 2011 Leila Hatami; Sareh Bayat; Sarina Farhadi; Kimia Hosseini / BERLIN-ACTOR W 2011 Peyman Moaadi; Shahab Hosseini; Ali-Asghar Shahbazi; Babak Karimi / AA-INTL W 2012 / AA-OSP N 2012 Asghar Farhadi
12 Angry Men | 1957 | Q2345 | 389 | ? | GBEAR W 1957 / AA-PIC N 1958 / AA-DIR N 1958 Sidney Lumet / AA-ASP N 1958 Reginald Rose / BAFTA-FILM N 1958 / GG-DRAMA N 1958 / GG-DIR N 1958 Sidney Lumet / GG-ACTOR-D N 1958 Henry Fonda / GG-SACTOR N 1958 Lee J. Cobb
Whiplash | 2014 | Q15648198 | 244786 | 2014-01-16 sundance | SUND W 2014 / AA-PIC N 2015 / AA-SACTOR W 2015 J. K. Simmons / AA-ASP N 2015 Damien Chazelle / GG-SACTOR W 2015 J. K. Simmons
CODA | 2021 | Q104686893 | 776503 | 2021-01-28 sundance | SUND W 2021 / AA-PIC W 2022 / AA-SACTOR W 2022 Troy Kotsur / AA-ASP W 2022 Siân Heder / GG-DRAMA N 2022 / GG-SACTOR N 2022 Troy Kotsur
Slumdog Millionaire | 2008 | Q125076 | 12405 | 2008-08-30 telluride | TIFF W 2008 / AA-PIC W 2009 / AA-DIR W 2009 Danny Boyle / AA-ASP W 2009 Simon Beaufoy / BAFTA-FILM W 2009 / GG-DRAMA W 2009 / GG-DIR W 2009 Danny Boyle
Casablanca | 1942 | Q132689 | 289 | 1942-11-26 new york | AA-PIC W 1944 / AA-DIR W 1944 Michael Curtiz / AA-ACTOR N 1944 Humphrey Bogart / AA-SACTOR N 1944 Claude Rains / AA-ASP W 1944 Julius J. Epstein; Philip G. Epstein; Howard Koch
The Godfather | 1972 | Q47703 | 238 | 1972-03-14 loew | AA-PIC W 1973 / AA-DIR N 1973 Francis Ford Coppola / AA-ACTOR W 1973 Marlon Brando / AA-SACTOR N 1973 James Caan; Robert Duvall; Al Pacino / AA-ASP W 1973 Mario Puzo; Francis Ford Coppola / GG-DRAMA W 1973 / GG-DIR W 1973 Francis Ford Coppola / GG-ACTOR-D W 1973 Marlon Brando / GG-ACTOR-D N 1973 Al Pacino / GG-SACTOR N 1973 James Caan
Moonlight | 2016 | Q21527875 | 376867 | 2016-09-02 telluride | AA-PIC W 2017 / AA-DIR N 2017 Barry Jenkins / AA-SACTOR W 2017 Mahershala Ali / AA-SACTRESS N 2017 Naomie Harris / AA-ASP W 2017 Barry Jenkins; Tarell Alvin McCraney / BAFTA-FILM N 2017 / GG-DRAMA W 2017 / GG-DIR N 2017 Barry Jenkins / GG-SACTOR N 2017 Mahershala Ali / GG-SACTRESS N 2017 Naomie Harris
Everything Everywhere All at Once | 2022 | Q83808444 | 545611 | 2022-03-11 south by southwest | AA-PIC W 2023 / AA-DIR W 2023 Daniel Kwan; Daniel Scheinert / AA-ACTRESS W 2023 Michelle Yeoh / AA-SACTOR W 2023 Ke Huy Quan / AA-SACTRESS W 2023 Jamie Lee Curtis / AA-SACTRESS N 2023 Stephanie Hsu / AA-OSP W 2023 Daniel Kwan; Daniel Scheinert / BAFTA-FILM N 2023 / GG-MC N 2023 / GG-DIR N 2023 Daniel Kwan; Daniel Scheinert / GG-ACTRESS-MC W 2023 Michelle Yeoh / GG-SACTOR W 2023 Ke Huy Quan / GG-SACTRESS N 2023 Jamie Lee Curtis
The Power of the Dog | 2021 | Q85323337 | 600583 | 2021-09-02 venice | AA-PIC N 2022 / AA-DIR W 2022 Jane Campion / AA-ACTOR N 2022 Benedict Cumberbatch / AA-SACTOR N 2022 Jesse Plemons; Kodi Smit-McPhee / AA-SACTRESS N 2022 Kirsten Dunst / AA-ASP N 2022 Jane Campion / BAFTA-FILM W 2022 / GG-DRAMA W 2022 / GG-DIR W 2022 Jane Campion / GG-ACTOR-D N 2022 Benedict Cumberbatch / GG-SACTOR W 2022 Kodi Smit-McPhee / GG-SACTRESS N 2022 Kirsten Dunst
Lawrence of Arabia | 1962 | Q228186 | 947 | 1962-12-10 london | AA-PIC W 1963 / AA-DIR W 1963 David Lean / AA-ACTOR N 1963 Peter O'Toole / AA-SACTOR N 1963 Omar Sharif / AA-ASP N 1963 Robert Bolt; Michael Wilson / BAFTA-FILM W 1963 / GG-DRAMA W 1963 / GG-DIR W 1963 David Lean / GG-ACTOR-D N 1963 Peter O'Toole; Anthony Quinn / GG-SACTOR W 1963 Omar Sharif
The Last Metro | 1980 | Q1049604 | 1716 | none | CESAR-FILM W 1981 / AA-INTL N 1981
A Prophet | 2009 | Q1061541 | 21575 | 2009-05-16 cannes | CESAR-FILM W 2010 / AA-INTL N 2010
Lady Bird | 2017 | Q27480769 | 391713 | 2017-09-01 telluride | AA-PIC N 2018 / AA-DIR N 2018 Greta Gerwig / AA-ACTRESS N 2018 Saoirse Ronan / AA-SACTRESS N 2018 Laurie Metcalf / AA-OSP N 2018 Greta Gerwig / GG-MC W 2018 / GG-ACTRESS-MC W 2018 Saoirse Ronan / GG-SACTRESS N 2018 Laurie Metcalf
La La Land | 2016 | Q20856802 | 313369 | 2016-08-31 venice | VOLPI-ACTRESS W 2016 Emma Stone / TIFF W 2016 / AA-PIC N 2017 / AA-DIR W 2017 Damien Chazelle / AA-ACTOR N 2017 Ryan Gosling / AA-ACTRESS W 2017 Emma Stone / AA-OSP N 2017 Damien Chazelle / BAFTA-FILM W 2017 / GG-MC W 2017 / GG-DIR W 2017 Damien Chazelle / GG-ACTOR-MC W 2017 Ryan Gosling / GG-ACTRESS-MC W 2017 Emma Stone
Boyhood | 2014 | Q4103201 | 85350 | 2014-01-19 sundance | BERLIN-DIR W 2014 Richard Linklater / AA-PIC N 2015 / AA-DIR N 2015 Richard Linklater / AA-SACTOR N 2015 Ethan Hawke / AA-SACTRESS W 2015 Patricia Arquette / AA-OSP N 2015 Richard Linklater / BAFTA-FILM W 2015 / GG-DRAMA W 2015 / GG-DIR W 2015 Richard Linklater / GG-SACTOR N 2015 Ethan Hawke / GG-SACTRESS W 2015 Patricia Arquette
Rear Window | 1954 | Q34414 | 567 | 1954-08-04 new york | AA-DIR N 1955 Alfred Hitchcock / AA-ASP N 1955 John Michael Hayes / BAFTA-FILM N 1955
Bicycle Thieves | 1948 | Q172837 | 5156 | ? | AA-HON W 1950 / AA-ASP N 1950 Cesare Zavattini / BAFTA-FILM W 1950
Seven Samurai | 1954 | Q189540 | 346 | none | BAFTA-FILM N 1956
The 400 Blows | 1959 | Q162331 | 147 | 1959-05-04 cannes | CANNES-DIR W 1959 François Truffaut / AA-OSP N 1960 François Truffaut; Marcel Moussy / BAFTA-FILM N 1961
In the Mood for Love | 2000 | Q1056853 | 843 | 2000-05-20 cannes | CANNES-ACTOR W 2000 Tony Leung Chiu-wai
City of God | 2002 | Q220741 | 598 | 2002-05-18 cannes | AA-DIR N 2004 Fernando Meirelles / AA-ASP N 2004 Bráulio Mantovani
Pan's Labyrinth | 2006 | Q216006 | 1417 | 2006-05-27 cannes | AA-OSP N 2007 Guillermo del Toro / AA-INTL N 2007
Portrait of a Lady on Fire | 2019 | Q63246568 | 531428 | 2019-05-19 cannes | CESAR-FILM N 2020
Drive My Car | 2021 | Q107107865 | 758866 | 2021-07-11 cannes | AA-PIC N 2022 / AA-DIR N 2022 Ryusuke Hamaguchi / AA-ASP N 2022 Ryusuke Hamaguchi; Takamasa Oe / AA-INTL W 2022
All About My Mother | 1999 | Q329805 | 99 | ? | CANNES-DIR W 1999 Pedro Almodóvar / AA-INTL W 2000
There Will Be Blood | 2007 | Q244315 | 7345 | 2007-09-27 fantastic fest | BERLIN-DIR W 2008 Paul Thomas Anderson / AA-PIC N 2008 / AA-DIR N 2008 Paul Thomas Anderson / AA-ACTOR W 2008 Daniel Day-Lewis / AA-ASP N 2008 Paul Thomas Anderson / BAFTA-FILM N 2008 / GG-DRAMA N 2008 / GG-ACTOR-D W 2008 Daniel Day-Lewis
The Thing | 1982 | Q210756 | 1091 | none |
Heat | 1995 | Q42198 | 949 | ? |
Aftersun | 2022 | Q111668106 | 965150 | 2022-05-21 critics | AA-ACTOR N 2023 Paul Mescal
"""

# Twelve more films, written down before the code was ever run on them, and never used to adjust it.
# The forty above were also the films the code was adjusted on, so these are the fairer measure.
HELD_OUT = """
Oppenheimer | 2023 | Q108839994 | 872585 | ? | AA-PIC W 2024 / AA-DIR W 2024 Christopher Nolan / AA-ACTOR W 2024 Cillian Murphy / AA-SACTOR W 2024 Robert Downey Jr. / AA-SACTRESS N 2024 Emily Blunt / AA-ASP N 2024 Christopher Nolan / BAFTA-FILM W 2024 / GG-DRAMA W 2024 / GG-DIR W 2024 Christopher Nolan / GG-ACTOR-D W 2024 Cillian Murphy / GG-SACTOR W 2024 Robert Downey Jr. / GG-SACTRESS N 2024 Emily Blunt
Pulp Fiction | 1994 | Q104123 | 680 | ? | PALME W 1994 / AA-PIC N 1995 / AA-DIR N 1995 Quentin Tarantino / AA-ACTOR N 1995 John Travolta / AA-SACTOR N 1995 Samuel L. Jackson / AA-SACTRESS N 1995 Uma Thurman / AA-OSP W 1995 Quentin Tarantino; Roger Avary / BAFTA-FILM N 1995 / GG-DRAMA N 1995 / GG-DIR N 1995 Quentin Tarantino / GG-ACTOR-D N 1995 John Travolta / GG-SACTOR N 1995 Samuel L. Jackson / GG-SACTRESS N 1995 Uma Thurman
Shoplifters | 2018 | Q48765577 | 505192 | 2018-05-13 cannes | PALME W 2018 / AA-INTL N 2019
The Piano | 1993 | Q117315 | 713 | ? | PALME W 1993 / CANNES-ACTRESS W 1993 Holly Hunter / AA-PIC N 1994 / AA-DIR N 1994 Jane Campion / AA-ACTRESS W 1994 Holly Hunter / AA-SACTRESS W 1994 Anna Paquin / AA-OSP W 1994 Jane Campion / BAFTA-FILM N 1994 / GG-DRAMA N 1994 / GG-DIR N 1994 Jane Campion / GG-ACTRESS-D W 1994 Holly Hunter / GG-SACTRESS N 1994 Anna Paquin
Schindler's List | 1993 | Q483941 | 424 | ? | AA-PIC W 1994 / AA-DIR W 1994 Steven Spielberg / AA-ACTOR N 1994 Liam Neeson / AA-SACTOR N 1994 Ralph Fiennes / AA-ASP W 1994 Steven Zaillian / BAFTA-FILM W 1994 / GG-DRAMA W 1994 / GG-DIR W 1994 Steven Spielberg / GG-ACTOR-D N 1994 Liam Neeson / GG-SACTOR N 1994 Ralph Fiennes
Fargo | 1996 | Q222720 | 275 | ? | CANNES-DIR W 1996 Joel Coen / AA-PIC N 1997 / AA-DIR N 1997 Joel Coen / AA-ACTRESS W 1997 Frances McDormand / AA-SACTOR N 1997 William H. Macy / AA-OSP W 1997 Joel Coen; Ethan Coen / BAFTA-FILM N 1997 / GG-MC N 1997 / GG-DIR N 1997 Joel Coen / GG-ACTRESS-MC N 1997 Frances McDormand
The Favourite | 2018 | Q22001133 | 375262 | 2018-08-30 venice | VOLPI-ACTRESS W 2018 Olivia Colman / AA-PIC N 2019 / AA-DIR N 2019 Yorgos Lanthimos / AA-ACTRESS W 2019 Olivia Colman / AA-SACTRESS N 2019 Emma Stone; Rachel Weisz / AA-OSP N 2019 Deborah Davis; Tony McNamara / BAFTA-FILM N 2019 / GG-MC N 2019 / GG-ACTRESS-MC W 2019 Olivia Colman / GG-SACTRESS N 2019 Emma Stone; Rachel Weisz
Oldboy | 2003 | Q475693 | 670 | none |
Y Tu Mamá También | 2001 | Q128848 | 1391 | none | AA-OSP N 2003 Alfonso Cuarón; Carlos Cuarón
Titane | 2021 | Q105393862 | 630240 | 2021-07-13 cannes | PALME W 2021
Brokeback Mountain | 2005 | Q160618 | 142 | 2005-09-02 venice | GLION W 2005 / AA-PIC N 2006 / AA-DIR W 2006 Ang Lee / AA-ACTOR N 2006 Heath Ledger / AA-SACTOR N 2006 Jake Gyllenhaal / AA-SACTRESS N 2006 Michelle Williams / AA-ASP W 2006 Larry McMurtry; Diana Ossana / BAFTA-FILM W 2006 / GG-DRAMA W 2006 / GG-DIR W 2006 Ang Lee / GG-ACTOR-D N 2006 Heath Ledger / GG-SACTRESS N 2006 Michelle Williams
The Zone of Interest | 2023 | Q115993222 | 467244 | 2023-05-19 cannes | AA-PIC N 2024 / AA-DIR N 2024 Jonathan Glazer / AA-ASP N 2024 Jonathan Glazer / AA-INTL W 2024 / GG-DRAMA N 2024
"""

films = []
for held_out, line in [(False, l) for l in FILMS.strip().splitlines()] + [(True, l) for l in HELD_OUT.strip().splitlines()]:
    title, year, wikidata_id, tmdb_id, premiere, awards = [part.strip() for part in line.split("|")]
    film = {"title": title, "year": int(year), "wikidataId": wikidata_id, "tmdbId": int(tmdb_id), "heldOut": held_out, "awards": []}
    if premiere == "none":
        film["premiere"] = None
    elif premiere != "?":
        date, place = premiere.split(" ", 1)
        film["premiere"] = {"date": date, "placeHas": place}
    for award in filter(None, (a.strip() for a in awards.split(" / "))):
        key, result, award_year, *people = award.split(" ", 3)
        film["awards"].append({
            "name": AWARDS[key], "won": result == "W", "year": int(award_year),
            "people": [p.strip() for p in people[0].split(";")] if people else [],
        })
    films.append(film)

json.dump({"winsOnly": [AWARDS[k] for k in WINS_ONLY], "checked": sorted(AWARDS.values()), "films": films},
          open("truth.json", "w"), indent=1, ensure_ascii=False)
print(len(films), "films,", sum(len(f["awards"]) for f in films), "awards")
