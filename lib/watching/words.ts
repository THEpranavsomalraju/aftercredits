// The ordinary English words the reader (lib/watching/read.ts) needs besides the settled names in names.ts.
// All in lower case, with straight apostrophes.
//
// These say what a line about watching is made of. A word that is in none of them is not understood, and the reader
// leaves alone whatever leans on it. So do not add words here to keep them out: a word nobody listed is already out.

const set = (words: string) => new Set(words.trim().split(/\s+/));

/** Words for watching a film, and for what one thought of it: "loved it on Netflix". */
export const WATCHED = set(`
  saw see seen watch watched watching caught found streamed rented went stayed viewed rewatched rewatching finished started
  loved liked enjoyed hated
`);

/** What those words are about: "saw it", "watched this film". */
export const THE_FILM = set("it this that these them film movie one");

/** Words that say when, or that say nothing about how, and may stand anywhere in a line about watching. */
export const HARMLESS = set(`
  today tonight yesterday last night morning afternoon evening weekend week month year summer winter spring autumn christmas
  monday tuesday wednesday thursday friday saturday sunday this late early midnight matinee finally first just
  annual yearly screening screenings showing premiere preview rental print copy date movie film mostly also anyway then free account opening half lol haha ugh obviously
  january february march april june july august september october november december
`);

/** Short phrases of the same sort. */
export const HARMLESS_PHRASES = ["in bed", "in the dark", "on the couch", "on the sofa", "at last", "in years", "in one sitting", "for free", "at night", "at christmas", "late show", "early show", "this time", "first time", "in 4k", "on our anniversary", "for the first time", "in the park", "no ads", "watch party", "for my birthday", "for his birthday", "for her birthday", "for our anniversary"];

/** Words that go before a name and belong to it: "my old laptop". */
export const MINE = set("my our his her their your");
export const THE = set("the a an");
export const DESCRIBES_THINGS = set("old new big little small tiny huge local empty packed full busy quiet nearly half crowded cheap own same work long short favourite favorite beautiful lovely gorgeous");

export const AND = set("and & + plus");
/** Joining words a name may stand before. Anything may follow them: "Netflix with popcorn". */
export const GOES_ON = set("with w/ w on at @ via from near through using");
/** A new thought starts at each of these. */
export const NEW_THOUGHT = set("but then while because so though although which where who");

/** Up to the next comma or new thought, the words after one of these did not happen, or not this time. */
export const NOT_SO = set(`
  not never no wasn't isn't didn't don't doesn't couldn't can't cannot won't wouldn't weren't haven't hadn't hasn't shouldn't aren't ain't
  will gonna going would could should might may must shall need needs needed want wants wanted wanna wish wished hope hoped hoping
  plan planning planned if unless until before after when since like than instead without except almost nearly supposed meant missed skipped
  i'd we'd you'd he'd she'd i'll we'll you'll he'll she'll they'd they'll tried trying let's lets rather prefer due worth next imagine
`);

/** Small words that are never part of a cinema's name. */
export const FUNCTION_WORDS = set(`
  i you he she we they me him us it its this that these those my our his her their your the a an and or but nor of for to from
  in on at by with as is was are were be been being am has have had do does did will would can could should may might must not no
  so if than then there here what who when where why how very too all some any every just only also up down out off over under again
`);

/** People by what they are to someone. After "with", these are company. */
export const RELATIONS = set(`
  dad daddy father mom mum mam mommy mummy mama mother amma nanna appa papa parents folks brother brothers bro sister sisters sis
  sibling siblings son sons daughter daughters kid kids child children baby toddler twins
  grandma grandpa gran nan nana granny grandmother grandfather grandparents grandkids ammamma tatha thatha
  aunt auntie uncle cousin cousins niece nephew nieces nephews inlaws family fam
  wife wifey husband hubby partner spouse fiance fiancee boyfriend girlfriend bf gf date ex
  friend friends bestie besties mate mates pal pals buddy buddies gang crew squad boys girls lads guys
  roommate roommates flatmate flatmates housemate housemates neighbour neighbours neighbor neighbors
  coworker coworkers colleague colleagues classmates club everyone everybody strangers
  dog dogs cat cats puppy kitten her him them someone somebody
`);
/** Words that may stand before one of those: "my two best friends", "the whole family". */
export const DESCRIBES_PEOPLE = set(`
  a an the my our his her their some two three four five six few both all old new best good dear close little younger older big
  whole entire extended other film movie book work school uni college great step
`);
/** A title before a surname: "Dr. Patel", "Uncle Ravi". */
export const TITLES = set("dr mr mrs ms miss prof uncle aunt auntie aunty cousin grandma grandpa");
/** A word of respect after a name: "Ravi garu". */
export const HONORIFICS = set("garu ji anna akka bhai didi san");
/** Capitals that are not people. */
export const NOT_NAMES = set(`
  english french spanish german italian japanese korean chinese hindi telugu tamil dutch swedish danish russian portuguese arabic
  dolby atmos laser technicolor god santa covid wifi bluetooth airpods subtitles captions popcorn
`);

/**
 * Common first names, for lines written all in lower case: "with sam". Names that are also words are left out
 * (grace, will, mark, joy), because "with grace" is not company. Any other name still counts with a capital.
 */
export const FIRST_NAMES = set(`
  sam maya alex ben dan dev leo mia noah liam emma olivia ava sophia isabella amelia lucas ethan mason logan james john jon michael mike
  david dave daniel matt matthew chris christopher andrew andy josh joshua ryan tyler kevin brian eric jason justin adam aaron nathan zach
  zack kyle sean shaun ian luke jake jacob joe joseph tom thomas tim timothy steve steven stephen peter paul george henry harry oliver ollie
  jess jessica jen jenny jennifer sarah sara emily hannah lauren rachel becca rebecca katie kate kathy katherine liz lizzie elizabeth anna ana
  annie amy laura lisa linda maria mary megan meg nicole nina natalie olga rosa sofia zoe chloe ella lily lucy molly abby abigail claire
  priya ravi rahul arjun anil sunil vijay ajay kiran deepa divya sneha pooja neha aditya rohan rohit karthik lakshmi
  max marcus leela meera anika anjali asha dev kavya sai srinivas ramesh suresh venkat krishna
  carlos jose juan luis miguel diego pablo javier sofia elena lucia carmen kofi ama kwame ade ines tomas theo lena omar ali fatima hassan yusuf
  wei ming yuki kenji haruto jin hana mei ling jo bea otto nico hank
`);

/** What makes a name a cinema's: "at the Prism Cinema". */
export const CINEMA_WORDS = set("cinema cinemas theatre theatres theater theaters kino picturehouse cinematheque multiplex movieplex");
/** Kinds of film, not cinemas: "World Cinema". Words for a country or language are left out by NOT_NAMES. */
export const KINDS_OF_CINEMA = set("world pure peak true real art arthouse slow modern classic silent horror indian american british european african asian latin queer great");
/** Words a place's name ends in, so "regal union square" is a cinema and "regal costumes" is not. */
export const PLACE_WORDS = set("square mills mall park street road lane avenue center centre village town city station hill hills point plaza crossing landing heights creek river lake bay harbor harbour bridge gate quarter junction");
/** Something of a chain's that is not a cinema: "AMC Stubs", "the amc app". */
export const NOT_THE_CINEMA = set("app stubs card gift stock popcorn trailer");

/** Words for someone's home, after whose it is: "Sam's place". */
export const HOMES = set("house place flat apartment");

/** Making a film, not watching one: "they shot it on 35mm". */
export const MADE = set("shot filmed filming made recorded animated directed produced edited projected converted mastered presented set");
