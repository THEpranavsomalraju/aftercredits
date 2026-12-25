// The plain English words the reader (lib/watching/read.ts) needs besides the settled names in names.ts.
// All in lower case, with straight apostrophes.

const set = (words: string) => new Set(words.trim().split(/\s+/));

/** Words that only join a line together. On their own they say nothing, so they are not kept as left over. */
export const JOINING = set(`
  a an the and & + at @ on in to of for from by via with w/ w it this that i we was were is then so but just also
  saw seen see seeing watched watching watch caught streamed streaming rented went stayed took using through finally my our
`);

/** A name may start straight after one of these: "saw it on my laptop". */
export const LEADS_IN = set(`
  a an the and & + at @ on in to from by via with w/ w it this that then so my our his her their
  saw seen watched watching caught streamed streaming rented went stayed using through old new free
`);

/** A name may end straight before one of these: "prime with Sam". */
export const ENDS_BEFORE = set(`
  and & + at @ on in with w/ w to for from via then but while after before during near again so because until since rental premiere
`);

/** After one of these, what follows did not happen, up to the next comma or "but". */
export const NOT_SO = set(`
  not never wasn't isn't didn't don't couldn't can't won't wouldn't weren't haven't hadn't
  wish wished should would could wanted want hoped missed instead supposed almost nearly
`);
/** Two words that do the same. */
export const NOT_SO_PAIRS = set("next_time last_time rather_than sold_out_of too_late");
/** These take away only the words up to the next joining word: "without Sam at home", "no ads on Tubi". */
export const NOT_THIS = set("no without");

/** People by what they are to someone. After "with", these are company. */
export const RELATIONS = set(`
  dad daddy father mom mum mam mommy mummy mama mother amma nanna appa papa ma pa parents folks brother brothers bro sister sisters sis
  sibling siblings son sons daughter daughters kid kids child children baby toddler twins
  grandma grandpa gran nan nana granny grandmother grandfather grandparents grandkids ammamma tatha thatha
  aunt auntie uncle cousin cousins niece nephew nieces nephews inlaws family fam
  wife wifey husband hubby partner spouse fiance fiancee boyfriend girlfriend bf gf date ex
  friend friends bestie besties mate mates pal pals buddy buddies gang crew squad boys girls lads guys
  roommate roommates flatmate flatmates housemate housemates neighbour neighbours neighbor neighbors
  coworker coworkers colleague colleagues team class classmates students club everyone everybody people strangers
  dog dogs cat cats puppy kitten her him them someone somebody
`);
/** Words that may stand before one of those: "my two best friends", "the whole family". */
export const DESCRIBES_PEOPLE = set(`
  a an the my our his her their some two three four five six few both all old new best good dear close little younger older big
  whole entire extended other film movie book work school uni college great step
`);
/** A word of respect after a name: "Ravi garu". */
export const HONORIFICS = set("garu ji anna akka bhai didi san");

/** What people watch with and is not a person. */
export const NOT_PEOPLE = set(`
  popcorn ads ad adverts subtitles subs captions commentary headphones earphones airpods wine beer beers whiskey whisky gin
  pizza snacks dinner lunch breakfast food nachos soda coffee tea chocolate candy sweets chips crisps curry noodles sushi
  hangover cold flu fever covid headache migraine lights light sound volume expectations feelings tears joy music score
  orchestra intro introduction intermission interval q&a vpn glasses ice cream cake chai milk water juice
  audio dub dubbing description english french spanish german italian japanese korean hindi telugu tamil
  nobody none nothing me myself love care caution interest pleasure regret relief difficulty breaks pauses interruptions
  dolby atmos surround
`);
/** First names that end in "s". Any other lower-case word that does is taken for a thing: "with snacks". */
export const NAMES_IN_S = set("chris james lucas jess tess ross thomas nicholas nicolas marcus carlos alexis agnes iris francis louis luis elias jonas silas andreas ines");

/** Words that are not part of a cinema's name, so a name stops before them. */
export const NOT_IN_A_NAME = set(`
  and & + at @ on with w/ w for from by via to again after before during while then but so because was is were it this that
  i we my our last yesterday today tonight this morning afternoon evening matinee night date tuesday wednesday thursday
  friday saturday sunday monday screening screenings showing premiere preview marathon double bill tickets ticket seats popcorn
  packed empty full busy sold loved hated great amazing finally first second third rewatch near around
  saw seen watched went caught took restored director's extended theatrical
  pure true real peak art slow world modern classic silent horror indian french italian japanese korean british american what faith
`);

/** After a chain's name, these mean something of the chain's and not one of its cinemas: "the AMC app". */
export const NOT_THE_CINEMA = set("app stubs card gift membership trailer unlimited");

/** What follows "at" and is not the name of a place. */
export const NOT_A_PLACE = set(`
  midnight noon night dawn dusk last least all first once end beginning start time moment weekend minute same christmas easter
  thanksgiving a an my our his her their gunpoint random uni university college campus work school home
  beach library museum bar pub gym party hospital office airport church cabin club hotel park garden house wedding
  mall theater theatre cinema movies pictures expense crack request behest
`);

/** Words that make a name a cinema's: "the Prism Cinema". */
export const CINEMA_WORDS = set("cinema cinemas theatre theatres theater theaters kino picturehouse cinematheque");
/** Words before "cinema" that describe it and do not name it: "a packed theater". */
export const DESCRIBES_CINEMA = set(`
  a an the my our local empty packed full busy quiet small tiny little big huge old new nice nearly half favourite favorite same movie
  some this that
`);
/** What follows a person who was not there: "with Sam in spirit". */
export const NOT_THERE = set("spirit mind memory");
/** Words for someone's home, after whose it is: "Sam's place". */
export const HOMES = set("house place flat apartment home");
