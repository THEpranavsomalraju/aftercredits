"use client";

import { useState, type ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { Select, Textarea, TextInput } from "@/components/field";
import { Poster } from "@/components/poster";
import { StarRatingInput, Stars } from "@/components/star-rating";
import { TabPanel, Tabs } from "@/components/tabs";
import { ratingValues } from "@/lib/ratings";

// Made-up people and films from design/demo.html.
const people = [
  { name: "marlowe", color: "#ffb86b" },
  { name: "tessitura", color: "#8fd3f7" },
  { name: "reelgrief", color: "#b9f78f" },
];

const tabs = [
  { id: "reviews", label: "Reviews" },
  { id: "discussion", label: "Discussion" },
];

// A stand-in poster image, so the image state shows without a real poster.
const sampleImage =
  "data:image/svg+xml," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 300'>" +
      "<rect width='200' height='300' fill='#123a5a'/><circle cx='140' cy='90' r='46' fill='#f7e6c4'/>" +
      "<path d='M0 300V210l70-60 60 50 70-40v140z' fill='#0b2438'/></svg>",
  );

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="mb-4 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Showcase() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [tab, setTab] = useState("reviews");
  const [rating, setRating] = useState<number | null>(null);

  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24">
      <h1 className="text-4xl font-bold tracking-tight">Components</h1>
      <p className="mt-2 text-soft">
        Every base component and its states. Build pages from these. This page is hidden on the live site.
      </p>

      <Section title="Button">
        <div className="flex flex-wrap items-center gap-3">
          <Button>White</Button>
          <Button variant="quiet">Quiet</Button>
          <Button variant="outlined">Outlined</Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button disabled>White, disabled</Button>
          <Button variant="quiet" disabled>
            Quiet, disabled
          </Button>
          <Button variant="outlined" disabled>
            Outlined, disabled
          </Button>
        </div>
      </Section>

      <Section title="Text input">
        <div className="grid max-w-[380px] gap-3">
          <label className="grid gap-1.5">
            <span className="font-semibold">Empty</span>
            <TextInput placeholder="Search title or director" />
          </label>
          <label className="grid gap-1.5">
            <span className="font-semibold">Filled</span>
            <TextInput defaultValue="Monsoon Letters" />
          </label>
          <label className="grid gap-1.5">
            <span className="font-semibold">Disabled</span>
            <TextInput defaultValue="Monsoon Letters" disabled />
          </label>
        </div>
      </Section>

      <Section title="Textarea">
        <div className="grid max-w-[620px] gap-3">
          <label className="grid gap-1.5">
            <span className="font-semibold">Empty</span>
            <Textarea placeholder="What was the film going for? Did it get there? Name a scene that shows it." />
          </label>
          <label className="grid gap-1.5">
            <span className="font-semibold">Disabled</span>
            <Textarea defaultValue="The rain is mixed so loud that characters have to lean in to be heard." disabled />
          </label>
        </div>
      </Section>

      <Section title="Select">
        <div className="flex max-w-[380px] flex-wrap gap-3">
          <Select aria-label="Sort by" defaultValue="everyone" className="flex-1 basis-[150px]">
            <option value="everyone">Everyone</option>
            <option value="debated">Most debated</option>
            <option value="newest">Newest</option>
          </Select>
          <Select aria-label="Genre, disabled" disabled className="flex-1 basis-[150px]">
            <option>All genres</option>
          </Select>
        </div>
      </Section>

      <Section title="Dialog">
        <Button variant="quiet" onClick={() => setDialogOpen(true)}>
          Open the dialog
        </Button>
        <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="What did you watch?">
          <TextInput type="search" placeholder="Search films" aria-label="Search films to log" />
          <p className="mt-3 text-sm text-soft">Press Escape or Close. Focus goes back to the button that opened it.</p>
        </Dialog>
      </Section>

      <Section title="Tabs">
        <Tabs id="demo" label="Film sections" tabs={tabs} selected={tab} onSelect={setTab} />
        <TabPanel tabsId="demo" tabId={tab}>
          <p className="mt-4 text-soft">
            {tab === "reviews" ? "The Reviews panel." : "The Discussion panel."} Use the left and right arrow keys to
            switch.
          </p>
        </TabPanel>
      </Section>

      <Section title="Star rating">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
          {[0, ...ratingValues()].map((value) => (
            <div key={value} className="flex items-center gap-2 text-sm">
              <Stars rating={value} />
              <span className="text-soft tabular-nums">{value.toFixed(1)}</span>
            </div>
          ))}
        </div>
        <p className="mt-6 font-semibold">Rating input</p>
        <StarRatingInput name="rating" value={rating} onChange={setRating} />
        <p className="text-sm text-soft">{rating === null ? "Nothing picked yet." : `Picked ${rating}.`}</p>
      </Section>

      <Section title="Avatar">
        <div className="flex flex-wrap items-center gap-4">
          {people.map((person) => (
            <div key={person.name} className="flex items-center gap-2">
              <Avatar name={person.name} color={person.color} />
              <span>{person.name}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Avatar name="marlowe" color={people[0].color} size="small" />
          <Avatar name="marlowe" color={people[0].color} size="medium" />
          <Avatar name="marlowe" color={people[0].color} size="large" />
          <Avatar name="you" />
          <span className="text-sm text-soft">Small, medium, large, and no color</span>
        </div>
      </Section>

      <Section title="Poster">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-3.5 gap-y-5">
          <div>
            <Poster title="Monsoon Letters" year={2017} color="#7a3b52" href="/" />
            <p className="mt-2 text-sm text-soft">Link, no image</p>
          </div>
          <div>
            <Poster title="Red Kite Summer" year={2019} src={sampleImage} href="/" />
            <p className="mt-2 text-sm text-soft">Link, with image</p>
          </div>
          <div>
            <Poster title="Night Bus 40" year={2021} color="#2d4a3e" />
            <p className="mt-2 text-sm text-soft">Not a link</p>
          </div>
          <div>
            <Poster title="Concrete Swans" />
            <p className="mt-2 text-sm text-soft">No color, no year</p>
          </div>
        </div>
      </Section>
    </main>
  );
}
