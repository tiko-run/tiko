// Made-up boards. `elements` has every kind of element, `pile` what lies over what.
import { readFileSync } from "node:fs";

const CODE = [
  "import os",
  "",
  "def greet(name: str) -> str:",
  "\t# tab and  two spaces",
  '\treturn f"Hello, {name}! This line is long enough to wrap inside of the block"',
].join("\n");
const at = (x, y) => ({ position: { x, y } });
const note = (id, x, y, data = {}, more = {}) => ({
  id,
  type: "sticky",
  ...at(x, y),
  width: 200,
  height: 150,
  data: {
    text: `Note ${id}: which documents do we need`,
    color: "yellow",
    ...data,
  },
  ...more,
});
const shape = (id, x, y, data = {}, more = {}) => ({
  id,
  type: "shape",
  ...at(x, y),
  width: 170,
  height: 120,
  data: { shape: "rectangle", text: `Shape ${id}`, color: "blue", ...data },
  ...more,
});
const text = (id, x, y, data = {}, more = {}) => ({
  id,
  type: "text",
  ...at(x, y),
  width: 200,
  data: { text: `Text ${id} second words`, ...data },
  ...more,
});
const card = (id, x, y, key, more = {}) => ({
  id,
  type: "task_card",
  ...at(x, y),
  data: { key, source: "demo", ...more },
});

export async function elements(board, request) {
  const { me } = await (await request.get("/api/auth/status")).json();
  const file = await (
    await request.post(`/api/boards/${board}/files`, {
      data: readFileSync(new URL("picture.png", import.meta.url)),
      headers: { "content-type": "image/png" },
    })
  ).json();
  const picture = {
    file: file.id,
    w: file.width,
    h: file.height,
    color: file.color,
  };
  const liked = { [`reaction:${me.id}`]: ["like", "party"] };
  const code = (id, x, y, data) => ({
    id,
    type: "code",
    ...at(x, y),
    width: 360,
    data: { text: CODE, language: "python", ...data },
  });
  return {
    nodes: [
      code("c1", 0, 0, {
        numbered: true,
        marked: [3],
        title: "greet.py, a title too long for its place",
      }),
      code("c2", 0, 290, { collapsed: true }),
      {
        id: "i1",
        type: "image",
        ...at(400, 0),
        width: 320,
        height: 200,
        data: picture,
      },
      {
        id: "i2",
        type: "image",
        ...at(420, 250),
        width: 160,
        height: 100,
        data: { ...picture, rotation: 30 },
      },
      {
        id: "k1",
        type: "image",
        ...at(610, 230),
        width: 110,
        height: 110,
        data: { sticker: "1f389", w: 512, h: 512, color: "#eeeeee" },
      },
      note("r1", 780, 20, {
        text: "Turned note with no marks",
        color: "pink",
        rotation: 20,
      }),
      shape("r2", 1040, 20, {
        shape: "hexagon",
        text: "Turned shape",
        rotation: -35,
      }),
      text(
        "r3",
        780,
        250,
        { text: "Turned words", rotation: 90 },
        { height: 50 },
      ),
      note("s1", 0, 370, { text: "Liked note", ...liked }),
      note("s2", 230, 370, {
        text: "Bottom",
        color: "green",
        valign: "bottom",
        align: "right",
      }),
      note("s3", 460, 400, {
        text: "Привет, 你好, مرحبا, नमस्ते",
        color: "violet",
      }),
      card("t1", 0, 580, "DEMO-1", liked),
      card("t2", 330, 580, "DEMO-4"),
      shape("h1", 690, 400, {
        shape: "ellipse",
        text: "Ellipse with a few words",
      }),
      shape("h2", 880, 400, { shape: "rhombus", color: "green" }),
      shape("h3", 1070, 400, { shape: "triangle", color: "orange" }),
      text("w1", 690, 560, {
        text: "Words of no set height that take a few lines here",
      }),
      text(
        "w2",
        920,
        560,
        { text: "Big and centered", font: 28, align: "center" },
        { width: 300 },
      ),
      text("w3", 690, 690, {
        text: "Bold and italic\none\ntwo",
        markdown: "**Bold** and *italic*\n- one\n- two",
      }),
      text(
        "w4",
        920,
        690,
        { text: "A link: https://example.com and `code`" },
        { width: 300 },
      ),
    ],
    edges: [
      {
        id: "e1",
        source: "i1",
        target: "r1",
        sourceHandle: "r",
        targetHandle: "l",
      },
      {
        id: "e2",
        source: "r1",
        target: "r2",
        sourceHandle: "r",
        targetHandle: "l",
      },
      {
        id: "e3",
        source: "h1",
        target: "w1",
        sourceHandle: "b",
        targetHandle: "t",
      },
    ],
  };
}

const day = (n) =>
  new Date(Date.UTC(2027, 0, 4 + n)).toISOString().slice(0, 10);
const plan = {
  start: day(0),
  end: day(90),
  scale: "week",
  labelWidth: 200,
  rows: Array.from({ length: 7 }, (_, i) => ({
    id: `r${i}`,
    title: `Task ${i} of the plan`,
    start: day(i * 6),
    end: day(i * 6 + 15),
  })),
  milestones: [],
  links: [],
};

export async function pile() {
  return {
    nodes: [
      {
        id: "f1",
        type: "frame",
        ...at(0, 0),
        width: 620,
        height: 380,
        data: { title: "Sprint 12", color: "blue" },
      },
      {
        id: "f2",
        type: "frame",
        ...at(680, 0),
        width: 500,
        height: 380,
        data: { title: "Later" },
      },
      note("a", 20, 40, {}, { parentId: "f1" }),
      shape("b", 170, 60, { shape: "ellipse" }, { parentId: "f1" }),
      card("c", 300, 40, "DEMO-2"),
      note("d", 40, 210, { color: "pink" }, { parentId: "f1" }),
      text("e", 260, 260, {}, { parentId: "f1" }),
      shape(
        "g",
        420,
        220,
        { shape: "rhombus", color: "green" },
        { parentId: "f1" },
      ),
      note("h", 30, 50, { color: "violet" }, { parentId: "f2" }),
      card("i", 160, 160, "DEMO-3"),
      note("j", 560, 180, { color: "orange" }),
      {
        id: "m",
        type: "module",
        ...at(60, 460),
        width: 640,
        // As tall as its rows: a shorter one grows by itself after it is opened.
        height: 400,
        data: { kind: "gantt", content: plan },
      },
      note("k", 40, 420, { color: "green" }),
      shape("l", 330, 560, { shape: "hexagon" }),
      text("n", 520, 700),
      note("o", 640, 620, { color: "pink" }),
      note("p", 860, 460, { text: "Turned note", rotation: 20 }),
      shape("q", 960, 560, { color: "orange" }),
      {
        id: "z",
        type: "anchor",
        ...at(1240, 440),
        width: 12,
        height: 12,
        data: {},
      },
    ],
    edges: [
      {
        id: "e1",
        source: "a",
        target: "g",
        sourceHandle: "r",
        targetHandle: "l",
      },
      {
        id: "e2",
        source: "j",
        target: "q",
        sourceHandle: "b",
        targetHandle: "t",
        data: { label: { text: "blocks" } },
      },
      {
        id: "e3",
        source: "h",
        target: "z",
        sourceHandle: "r",
        targetHandle: "l",
      },
      {
        id: "e4",
        source: "k",
        target: "o",
        sourceHandle: "r",
        targetHandle: "l",
        data: { label: { text: "over the plan", color: "yellow" } },
      },
    ],
  };
}

export { card, note, shape, text };
