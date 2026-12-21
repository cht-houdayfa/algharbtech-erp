import { describe, expect, it } from "vitest";
import { announcementFileHref, diaryFileHref, diaryFileProblem } from "./diary-files";

describe("diary files", () => {
  it("accepts documents and photos up to 10 MB", () => {
    expect(diaryFileProblem({ name: "exercice.PDF", size: 1000 })).toBeNull();
    expect(diaryFileProblem({ name: "tableau.jpg", size: 10 * 1024 * 1024 })).toBeNull();
    expect(diaryFileProblem({ name: "big.pdf", size: 10 * 1024 * 1024 + 1 })).toBe("size");
    expect(diaryFileProblem({ name: "page.html", size: 10 })).toBe("type");
    expect(diaryFileProblem({ name: "noext", size: 10 })).toBe("type");
    expect(diaryFileProblem({ name: "vide.pdf", size: 0 })).toBe("empty");
  });
  it("links staff and parents to their own download", () => {
    expect(diaryFileHref(7)).toBe("/api/diary-file/7");
    expect(diaryFileHref(7, 12)).toBe("/api/diary-file/7?student=12");
    expect(announcementFileHref(9)).toBe("/api/announcement-file/9");
    expect(announcementFileHref(9, true)).toBe("/api/announcement-file/9?parent=1");
  });
});
