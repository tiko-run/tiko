/**
 * Compares two screenshots in the page of a browser, which can read a PNG by itself. `lines` are
 * the lines of text in pixels of the picture. Gives the 5 by 5 squares where every pixel differs,
 * the lines that fit better a pixel or more away, the lines that are not there, and one picture of three: HTML, canvas, and where
 * they differ.
 */
export function compare(page, html, canvas, lines) {
  return page.evaluate(
    async ([shots, lines]) => {
      const [a, b] = await Promise.all(
        shots.map(async (shot) => {
          const image = new Image();
          image.src = `data:image/png;base64,${shot}`;
          await image.decode();
          const board = document.createElement("canvas");
          board.width = image.width;
          board.height = image.height;
          const g = board.getContext("2d");
          g.drawImage(image, 0, 0);
          return {
            g,
            board,
            ...{ px: g.getImageData(0, 0, image.width, image.height).data },
          };
        }),
      );
      const { width, height } = a.board;
      const apart = (i, j) =>
        Math.abs(a.px[i] - b.px[j]) +
        Math.abs(a.px[i + 1] - b.px[j + 1]) +
        Math.abs(a.px[i + 2] - b.px[j + 2]);

      // A square differs when one of its colors is brighter all over it, or darker: letters that
      // are smoothed in another way are both. For each pixel and each such way, the side of the
      // largest square that ends there.
      const squares = [];
      const WAYS = 6;
      let above = new Uint8Array((width + 1) * WAYS);
      for (let y = 0; y < height; y++) {
        const row = new Uint8Array((width + 1) * WAYS);
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          if (apart(i, i) <= 60) continue;
          let found = false;
          for (let way = 0; way < WAYS; way++) {
            const c = way >> 1;
            const by = (a.px[i + c] - b.px[i + c]) * (way % 2 ? 1 : -1);
            if (by <= 20) continue;
            const left = x * WAYS + way;
            const side =
              1 + Math.min(row[left], above[left], above[left + WAYS]);
            if (side === 5) found = true;
            // One that is found is not counted again with each pixel next to it.
            row[left + WAYS] = side % 5;
          }
          if (found) squares.push([x - 4, y - 4]);
        }
        above = row;
      }
      // How much of a line there is to see: the steps from each pixel to the next.
      const ink = (px, { x, y, w, h }) => {
        let sum = 0;
        for (let j = y; j < y + h; j++)
          for (let i = x; i < x + w; i++) {
            const at = (j * width + i) * 4;
            for (let c = 0; c < 3; c++)
              sum += Math.abs(px[at + c] - px[at + c + 4]);
          }
        return sum / (w * h);
      };
      const moved = [];
      const missing = [];
      const REACH = 5;
      for (const { text, ...line } of lines) {
        // What is seen of it, with room to look for it around.
        const x = Math.max(line.x, REACH);
        const y = Math.max(line.y, REACH);
        const w = Math.min(line.x + line.w, width - REACH) - x;
        const h = Math.min(line.y + line.h, height - REACH) - y;
        if (w < 8 || h < 5) continue;
        const at = { x, y, w, h };
        const inked = ink(a.px, at);
        // One that lies under another element is seen in neither.
        if (inked > 2 && ink(b.px, at) < inked / 2) {
          missing.push({ text, at });
          continue;
        }
        const score = (dx, dy) => {
          let sum = 0;
          for (let j = y; j < y + h; j++)
            for (let i = x; i < x + w; i++)
              sum += apart(
                (j * width + i) * 4,
                ((j + dy) * width + i + dx) * 4,
              );
          return sum / (w * h);
        };
        const here = score(0, 0);
        // Close enough: what is left is how each of them smooths a letter.
        if (here < 6) continue;
        let best = { by: [0, 0], score: here };
        for (let dy = -REACH; dy <= REACH; dy++)
          for (let dx = -REACH; dx <= REACH; dx++) {
            const s = score(dx, dy);
            if (s < best.score) best = { by: [dx, dy], score: s };
          }
        const far = Math.max(...best.by.map(Math.abs));
        // Two pixels of the picture are one of the page.
        if (far >= 2 && best.score < here * 0.7)
          moved.push({
            text,
            at,
            by: best.by.map((n) => n / 2),
            here,
            best: best.score,
          });
      }

      const all = document.createElement("canvas");
      all.width = width * 3;
      all.height = height;
      const g = all.getContext("2d");
      g.drawImage(a.board, 0, 0);
      g.drawImage(b.board, width, 0);
      g.globalAlpha = 0.3;
      g.drawImage(a.board, width * 2, 0);
      g.globalAlpha = 1;
      g.fillStyle = "#f0f";
      for (const [x, y] of squares)
        g.fillRect(width * 2 + x - 3, y - 3, 11, 11);
      for (const { at } of [...moved, ...missing])
        g.fillRect(width * 2 + at.x, at.y + at.h, at.w, 4);
      return {
        squares,
        moved,
        missing,
        picture: all.toDataURL("image/png").split(",")[1],
      };
    },
    [[html.toString("base64"), canvas.toString("base64")], lines],
  );
}

/** Every line of text on the board, from its HTML. */
export const linesOf = (page) =>
  page.evaluate(() => {
    const found = [];
    for (const node of document.querySelectorAll(".react-flow__node")) {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode;
        if (!text.data.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const r of range.getClientRects())
          if (r.width > 8 && r.height > 5)
            found.push({
              text: text.data.trim().slice(0, 40),
              x: Math.round(r.left * devicePixelRatio),
              y: Math.round(r.top * devicePixelRatio),
              w: Math.round(r.width * devicePixelRatio),
              h: Math.round(r.height * devicePixelRatio),
            });
      }
    }
    return found;
  });
