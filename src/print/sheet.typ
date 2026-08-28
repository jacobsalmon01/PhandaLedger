// PhandaLedger — printed character sheet
//
// Reads /data.json (see sheetData.ts for the shape) and lays out one sheet per
// character: front page (stats, attacks, resources), back page (spells,
// inventory, notes). Every character starts on an odd page so the party PDF
// prints duplex with no re-shuffling.
//
// Black ink only. Hairline rules. This is a per-level snapshot: permanent
// values print, every consumable (HP, slots, resources, conditions) prints
// empty for pencil. The DM's ledger is the truth, the paper is the scratchpad.

#let data = json("/data.json")

#let ink = black
#let rule = 0.6pt + ink
#let hair = 0.35pt + ink
#let dots = (paint: ink, thickness: 0.4pt, dash: "loosely-dotted")

// ── Type ────────────────────────────────────────────────────────────────────

#let display(body, size: 8pt, weight: "regular", tracking: 0.08em) = text(
  font: "Cinzel", size: size, weight: weight, tracking: tracking, upper(body),
)
#let lbl(body) = display(body, size: 5.6pt, tracking: 0.14em)
#let num(body, size: 16pt) = text(font: "Cinzel", size: size, weight: "bold", body)
#let small(body) = text(size: 7pt, body)
#let ital(body) = text(size: 7pt, style: "italic", body)

// Section heading: title with a hairline rule running to the right edge.
#let sec(title, right: none) = block(above: 9pt, below: 5pt, width: 100%, grid(
  columns: if right == none { (auto, 1fr) } else { (auto, 1fr, auto) },
  column-gutter: 6pt,
  align: horizon,
  display(title, size: 7.2pt, weight: "bold", tracking: 0.16em),
  line(length: 100%, stroke: hair),
  ..if right != none { (right,) } else { () },
))

// ── Marks ───────────────────────────────────────────────────────────────────

// Proficiency dot: 0 empty, 1 filled, 2 filled with a ring (expertise).
#let dot(level) = box(baseline: 15%, width: 8pt, height: 8pt, align(center + horizon,
  if level == 2 {
    circle(radius: 3.6pt, stroke: hair, inset: 0pt, align(center + horizon, circle(radius: 2pt, fill: ink)))
  } else if level == 1 {
    circle(radius: 2.7pt, fill: ink, stroke: hair)
  } else {
    circle(radius: 2.7pt, stroke: hair)
  }
))

// Tally boxes — always printed empty.
#let pip(size: 8.5pt) = box(width: size, height: size, stroke: hair, baseline: 15%)
#let pips(max, size: 8.5pt) = box(for i in range(max) {
  pip(size: size)
  if i < max - 1 { h(2.2pt) }
})

// Dotted write-in line.
#let writeline(width: 1fr) = box(width: width, baseline: -2pt, line(length: 100%, stroke: dots))

// Ruled lines that fill whatever height the enclosing block resolved to.
#let ruled(spacing: 0.235in) = layout(sz => {
  let n = calc.floor(sz.height / spacing)
  for i in range(n) {
    place(dy: (i + 1) * spacing - 2pt, line(length: 100%, stroke: dots))
  }
})

// ── Blocks ──────────────────────────────────────────────────────────────────

#let ability-box(a, s) = rect(width: 100%, stroke: rule, inset: 0pt, {
  block(width: 100%, inset: (x: 5pt, top: 4pt, bottom: 0pt), grid(
    columns: (1fr, auto), align: (left, right),
    lbl(a.label), display(a.key, size: 7pt, weight: "bold"),
  ))
  block(width: 100%, inset: (y: 1pt), align(center, num(a.mod, size: 21pt)))
  block(width: 100%, inset: (x: 5pt, y: 3pt), stroke: (top: hair), grid(
    columns: (1fr, auto), align: (left + horizon, right + horizon),
    [#lbl("save") #h(2pt) #dot(if s.prof { 1 } else { 0 }) #h(1pt) #text(font: "Cinzel", size: 8.5pt, weight: "bold", s.bonus)],
    circle(radius: 6pt, stroke: hair, inset: 0pt, align(center + horizon, text(size: 7.5pt, str(a.score)))),
  ))
})

#let coin(value, label) = rect(width: 100%, stroke: rule, inset: (x: 3pt, top: 5pt, bottom: 4pt),
  align(center, stack(dir: ttb, spacing: 3.5pt, num(value, size: 14pt), lbl(label))),
)

#let skill-row(s) = grid(
  columns: (auto, 1fr, auto, 2.1em), column-gutter: 4pt, align: (left + horizon, left + horizon, right + horizon, right + horizon),
  dot(s.prof), text(size: 8pt, s.label), lbl(s.ability), text(font: "Cinzel", size: 8pt, weight: "bold", s.bonus),
)

#let hp-box(label, height: 0.62in, body) = rect(width: 100%, height: height, stroke: rule, inset: 4pt, {
  place(top + left, lbl(label))
  body
})

#let ordinal(n) = if n == 1 { "1st" } else if n == 2 { "2nd" } else if n == 3 { "3rd" } else { str(n) + "th" }

#let tag(t) = box(inset: (x: 2.5pt, y: 1pt), stroke: hair, baseline: 15%, text(size: 5.8pt, font: "Cinzel", tracking: 0.05em, upper(t)))

// ── Front page ──────────────────────────────────────────────────────────────

// Usable page area for the chosen paper (matches the `set page` margins below).
#let page-inner(paper) = {
  let (w, h) = if paper == "a4" { (210mm, 297mm) } else { (8.5in, 11in) }
  (width: w - 1.1in, height: h - 1.15in)
}

#let front(ch) = {
  let col-top = {
    if ch.dead { display("Deceased", size: 7pt, weight: "bold", tracking: 0.2em); v(2pt) }
    text(font: "Cinzel", size: 21pt, weight: "bold", ch.name)
    v(3pt)
    display(ch.subtitle, size: 7.4pt, tracking: 0.12em)
    v(6pt)
    line(length: 100%, stroke: rule)
    v(6pt)

    // Six ability boxes, each carrying its saving throw.
    grid(columns: (1fr,) * 6, column-gutter: 5pt,
      ..ch.abilities.zip(ch.saves).map(((a, s)) => ability-box(a, s)),
    )
    if ch.saveNote != "" { v(2pt); align(right, ital(ch.saveNote)) }
    v(6pt)

    // Combat coins.
    grid(columns: (1fr,) * 6, column-gutter: 5pt,
      coin(str(ch.stats.ac), "Armor Class"),
      coin(ch.stats.initiative, "Initiative"),
      coin(str(ch.stats.speed) + " ft", "Speed"),
      coin(ch.stats.prof, "Proficiency"),
      coin(str(ch.stats.passivePerception), "Passive Perception"),
      coin(if ch.stats.darkvision > 0 { str(ch.stats.darkvision) + " ft" } else { "—" }, "Darkvision"),
    )
    v(2pt)
  }

  let col-l = {
    sec("Skills")
    stack(dir: ttb, spacing: 3.4pt, ..ch.skills.map(skill-row))
    v(4pt)
    grid(columns: (auto, 1fr), column-gutter: 4pt, align: horizon,
      lbl("Legend"), text(size: 6.5pt)[#dot(0) none #h(4pt) #dot(1) proficient #h(4pt) #dot(2) expertise],
    )

    sec("Conditions")
    writeline()
    v(3pt)
    writeline()
    v(2pt)
    writeline()

    sec("Inspiration")
    grid(columns: (auto, 1fr), column-gutter: 5pt, align: horizon,
      box(width: 10pt, height: 10pt, stroke: rule),
      ital("Mark when granted"),
    )

    sec("Proficiencies")
  }

  let col-r = {
    // Hit points
    sec("Hit Points", right: [#lbl("hit dice") #h(3pt) #text(font: "Cinzel", size: 8pt, weight: "bold", ch.stats.hitDice)])
    grid(columns: (1.15in, 0.72in, 1fr), column-gutter: 6pt,
      hp-box("Current")[],
      hp-box("Temp")[],
      hp-box("Maximum")[#align(center + horizon, num(str(ch.hp.max), size: 24pt))],
    )
    v(4pt)
    grid(columns: (auto, 1fr), column-gutter: 6pt, align: horizon,
      lbl("HP ledger — running total"), line(length: 100%, stroke: hair),
    )
    v(3pt)
    grid(columns: (1fr,) * 10, rows: (0.24in,) * 2, stroke: hair, ..range(20).map(_ => []))
    v(5pt)
    grid(columns: (auto, 1fr, auto), column-gutter: 10pt, align: horizon,
      // Text labels, not ✓/✗ glyphs: the browser build ships only our five
      // fonts and has no fallback for symbols.
      [#lbl("Death saves") #h(6pt) #lbl("pass") #h(2pt) #for i in range(3) { dot(0) } #h(6pt) #lbl("fail") #h(2pt) #for i in range(3) { dot(0) }],
      [],
      [#lbl("Attacks / action") #h(4pt) #text(font: "Cinzel", size: 9pt, weight: "bold", str(ch.attacksPerAction))],
    )

    // Attacks — blank rows only while the list is short.
    sec("Attacks")
    table(
      columns: (1fr, 0.5in, 1.05in, 1.35in),
      stroke: (x: none, y: hair), inset: (x: 4pt, y: 3.6pt), align: (left + horizon, center + horizon, left + horizon, left + horizon),
      table.header(lbl("Weapon"), lbl("To hit"), lbl("Damage"), lbl("Notes")),
      ..ch.attacks.map(a => (
        text(size: 8.5pt, weight: "bold", a.name),
        text(font: "Cinzel", size: 9pt, weight: "bold", a.toHit),
        [#text(size: 8.5pt, a.damage) #text(size: 7pt, " " + a.type) #if a.alt != "" { linebreak(); ital(a.alt) }],
        [#for t in a.tags { tag(t); h(2pt) }],
      )).flatten(),
      ..range(calc.max(0, 3 - ch.attacks.len())).map(_ => ([#v(6pt)], [], [], [])).flatten(),
    )
    if ch.features.len() > 0 {
      v(3pt)
      for f in ch.features { block(above: 2pt, below: 2pt, text(size: 7.5pt, f)) }
    }

    // Resources — two columns once there are more than three.
    if ch.resources.len() > 0 {
      sec("Resources")
      let cells = ch.resources.map(r => grid(
        columns: (1fr, auto), column-gutter: 6pt, align: (left + horizon, right + horizon),
        [#text(size: 8.5pt, weight: "bold", r.name) #h(3pt) #ital(r.recharge)],
        if r.pips { pips(r.max) } else { [#writeline(width: 0.45in) #h(3pt) #text(size: 8pt, "of " + str(r.max))] },
      ))
      let cols = if ch.resources.len() > 3 { 2 } else { 1 }
      grid(columns: (1fr,) * cols, column-gutter: 12pt, row-gutter: 5pt, ..cells)
    }

    // Spellcasting — slot levels in two columns once there are more than three.
    if ch.spellcasting != none {
      let sc = ch.spellcasting
      sec("Spellcasting", right: ital("Spell list on the back"))
      grid(columns: (1fr, 1fr, 1fr), column-gutter: 5pt,
        coin(sc.ability, "Ability"), coin(str(sc.dc), "Save DC"), coin(sc.attack, "Spell Attack"),
      )
      if sc.slots.len() > 0 {
        v(5pt)
        let cells = sc.slots.map(s => grid(columns: (1.6em, auto), column-gutter: 4pt, align: horizon, lbl(ordinal(s.level)), pips(s.max)))
        let cols = if sc.slots.len() > 3 { 2 } else { 1 }
        grid(columns: (1fr,) * cols, column-gutter: 12pt, row-gutter: 4pt, ..cells)
      }
    }

    sec("Features & Traits")
  }

  let inner = page-inner(data.paper)
  let lw = 2.05in
  let gutter = 14pt
  let rw = inner.width - lw - gutter

  col-top
  // Both columns run to the page bottom and end in ruled pencil space — but
  // only when they fit. A loaded character (many weapons, resources, slot
  // levels) falls back to a flowing layout that may spill onto a second page
  // rather than overprint the footer.
  context {
    let avail = inner.height - measure(width: inner.width, col-top).height - 6pt
    let min-fill = 0.235in * 2
    let lh = measure(width: lw, col-l).height
    let rh = measure(width: rw, col-r).height
    if lh + min-fill <= avail and rh + min-fill <= avail {
      block(width: 100%, height: 1fr, grid(columns: (lw, rw), rows: (1fr,), column-gutter: gutter,
        col-l + block(width: 100%, height: 1fr, ruled()),
        col-r + block(width: 100%, height: 1fr, ruled()),
      ))
    } else {
      grid(columns: (lw, rw), column-gutter: gutter, col-l, col-r)
      block(width: 100%, height: 0.235in * 5, ruled())
    }
  }
}

// ── Back page ───────────────────────────────────────────────────────────────

#let spell-table(spells) = {
  let cols = (0.16in, 1fr, 0.62in, 0.62in, 0.95in, 0.36in, 2.2in)
  let rows = ()
  let levels = spells.map(s => s.level).dedup()
  for lv in levels {
    rows.push(table.cell(colspan: 7, inset: (x: 4pt, top: 6pt, bottom: 3pt), stroke: (bottom: rule),
      display(if lv == 0 { "Cantrips" } else { ordinal(lv) + " level" }, size: 6.5pt, weight: "bold", tracking: 0.16em)))
    for s in spells.filter(s => s.level == lv) {
      rows.push(dot(if s.always or s.item { 2 } else { 0 }))
      rows.push([#text(size: 8.2pt, weight: "bold", s.name)#if s.ritual { text(size: 6.5pt, " (R)") }])
      rows.push(text(size: 7pt, s.time))
      rows.push(text(size: 7pt, s.range))
      rows.push([#text(size: 7pt, s.duration)#if s.conc { text(size: 6.5pt, weight: "bold", " (C)") }])
      rows.push(text(size: 6.5pt, s.comps))
      rows.push(text(size: 7pt, s.notes))
    }
  }
  table(
    columns: cols, stroke: (x: none, y: hair), inset: (x: 3pt, y: 3pt),
    align: (center + horizon, left + horizon, left + horizon, left + horizon, left + horizon, left + horizon, left + horizon),
    table.header(lbl(""), lbl("Spell"), lbl("Time"), lbl("Range"), lbl("Duration"), lbl("V·S·M"), lbl("Notes")),
    ..rows,
  )
  v(3pt)
  text(size: 6.5pt)[#dot(0) fill when prepared #h(5pt) #dot(2) always prepared / from item #h(5pt) *(C)* concentration #h(5pt) *(R)* ritual]
}

#let back(ch) = {
  if ch.spells.len() > 0 {
    sec("Spells", right: if ch.spellcasting != none { ital("Save DC " + str(ch.spellcasting.dc) + " · attack " + ch.spellcasting.attack) } else { none })
    spell-table(ch.spells)
  }

  // Inventory + gold
  sec("Inventory", right: [#ital("fill") #dot(0) #ital("when equipped")])
  grid(columns: (1fr, 1.55in), column-gutter: 12pt,
    table(
      columns: (0.3in, 1fr, 0.2in, 0.55in, 1.6in),
      stroke: (x: none, y: hair), inset: (x: 4pt, y: 3.4pt),
      align: (right + horizon, left + horizon, center + horizon, right + horizon, left + horizon),
      table.header(lbl("Qty"), lbl("Item"), lbl(""), lbl("Value"), lbl("Notes")),
      ..ch.inventory.map(i => (
        text(size: 8pt, str(i.qty)),
        text(size: 8.2pt, weight: "bold", i.name),
        dot(if i.equipped { 1 } else { 0 }),
        text(size: 7.5pt, i.value),
        text(size: 7pt, if i.mods != "" and i.note != "" { i.mods + " · " + i.note } else { i.mods + i.note }),
      )).flatten(),
      ..range(calc.max(3, 8 - ch.inventory.len())).map(_ => ([#v(6pt)], [], dot(0), [], [])).flatten(),
    ),
    {
      for (k, label) in (("pp", "Platinum"), ("gp", "Gold"), ("ep", "Electrum"), ("sp", "Silver"), ("cp", "Copper")) {
        block(below: 4pt, rect(width: 100%, stroke: rule, inset: (x: 5pt, y: 4pt), grid(
          columns: (auto, 1fr, auto), column-gutter: 5pt, align: (left + horizon, right + horizon, right + horizon),
          lbl(label), writeline(), text(font: "Cinzel", size: 9pt, weight: "bold", str(ch.gold.at(k))),
        )))
      }
    },
  )

  // Notes, then ruled lines to the bottom of the page.
  sec("Notes")
  if ch.notes != "" { block(below: 6pt, text(size: 8pt, ch.notes)) }
  // Every character must use an even number of pages so duplex printing keeps
  // fronts on fronts. Read the page number here — before the fill, so the
  // decision cannot feed back into its own position — and when this sheet
  // ends on an odd page, add a ruled notes page rather than a blank one.
  context {
    let n = counter(page).get().first()
    block(width: 100%, height: 1fr, ruled())
    if calc.odd(n) {
      pagebreak()
      sec("Notes", right: ital("continued"))
      block(width: 100%, height: 1fr, ruled())
    }
  }
}

// ── Page setup ──────────────────────────────────────────────────────────────

#set text(font: "Gentium Book Plus", size: 8.5pt, fill: ink)
#set par(leading: 0.5em)
#set page(
  paper: data.paper,
  margin: (x: 0.55in, top: 0.55in, bottom: 0.6in),
  background: {
    place(dx: 0.3in, dy: 0.3in, rect(width: 100% - 0.6in, height: 100% - 0.6in, stroke: 1.1pt + ink))
    place(dx: 0.345in, dy: 0.345in, rect(width: 100% - 0.69in, height: 100% - 0.69in, stroke: hair))
  },
)

#let sheet(ch) = {
  set page(footer: context grid(
    columns: (1fr, auto, 1fr), align: (left, center, right),
    lbl("PhandaLedger"),
    display(ch.name, size: 6.5pt) + lbl(" · printed " + ch.printedAt),
    lbl(if counter(page).get().first() == 1 { "front" } else if counter(page).get().first() == 2 { "back" } else { "continued" }),
  ))
  counter(page).update(1)
  front(ch)
  pagebreak()
  back(ch)
}

#for (i, ch) in data.characters.enumerate() {
  if i > 0 { pagebreak() }
  sheet(ch)
}
