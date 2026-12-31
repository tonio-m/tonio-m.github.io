---
title: About Language Servers, NLP and Reading
date: 2026-12-25
confidence: ideas
lang: en
---

(100% of this text is human written)

I'm getting used to the AI coding workflow everyone is doing lately. But because of it, I find myself
 1. having to ask AI to drill down on information or be specific continuously, instead of outputting walls of text
2. using "go to reference" / "go to definition" language server tags for code navigation much more than I used to do, and much more proficiently than I did before. 

I don't always review code manually of course, but the times I feel the need the most, it's to understand the scope of a new module, or references of a piece of code. It seems to be the unstable part of the code that still needs revision, the "strategic" (and not tactical) programming that Matt Pocock talks about.

Because of that I got an idea while watching an Andy Matuschak talk ([https://www.youtube.com/watch?v=ycyCGCtScdc](https://www.youtube.com/watch?v=ycyCGCtScdc)) where he said we've had surprisingly little innovation in the way we handle text in the last 20 years, even with all this new tooling we have, I definitely agree.

The idea would be to have a "go to definition" and "go to reference" reader for natural language. In addition to some sort of syntax highlighting for natural language too. You might think of this idea as naive, like "natural language has ambiguity", or "prose works differently from procedural code", but the tooling is here already, we have the NLP formal basis: "go to definition" = "entity linking", "go to reference"  = "coreference resolution". 

And since the text is outputted by the LLM itself, it can output these additional "ctags" alongside the text, with the same context it used to generate it. Maybe this experiment makes walls natural language "reviewable", who knows...

From what I researched, there is only a company doing a version of this right now as a contract review platform: [https://www.definely.com/](https://www.definely.com/). And there is this arxiv from 2020 [https://arxiv.org/pdf/2009.14237v1](https://arxiv.org/pdf/2009.14237v1) with a lot of missing pieces from the tech that an llm would give us for free.

I'm thinking about doing a PoC with it, maybe. It's a space worth exploring. To think of the things we gained by reading on apple books: line guides for when you're tired + dictionary look ups for weird words of 18th century poetry. It already feels like a huge gain, but feels like more could be done about it, have more "cognitive offload" on the medium.

Actually, what we have done to reading has been actually destructive instead of constructive in some aspects. If you look at resizable epubs, and how the completely KILLED typesetting, which used to be and still are an art form for many people. And even how harder it is to read these dynamic resizable epubs compared to the originally typesetted PDF/physical books.

I think the balance weighs too much on negatives for reading for the past decades, that's why that new york times guy came up with the "Post-literate Society" concept. But I think the "brain rot" angle doesnt sum it up, and much can be done with tooling. And would also be cool to "modernize" prose with different primitives, just like programming gets new primitives all the time.