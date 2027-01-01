/**
 * Compares two screenshots in the page of a browser, which can read a PNG by itself. `lines` are
 * the lines of text in pixels of the picture. Gives the 5 by 5 squares where every pixel differs,
 * the lines that fit better a pixel or more away, and one picture of three: HTML, canvas, and where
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

      const squares = [];
      for (let y = 0; y + 5 <= height; y += 5)
        for (let x = 0; x + 5 <= width; x += 5) {
          let all = true;
          for (let k = 0; all && k < 25; k++) {
            const i = ((y + Math.floor(k / 5)) * width + x + (k % 5)) * 4;
            all = apart(i, i) > 60;
          }
          if (all) squares.push([x, y]);
        }
      const moved = [];
      const REACH = 5;
      for (const { text, x, y, w, h } of lines) {
        if (
          x < REACH ||
          y < REACH ||
          x + w > width - REACH ||
          y + h > height - REACH
        )
          continue;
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
            at: { x, y, w, h },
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
      for (const { at } of moved)
        g.fillRect(width * 2 + at.x, at.y + at.h, at.w, 4);
      return {
        squares,
        moved,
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
