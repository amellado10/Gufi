import { describe, expect, it } from "vitest";
import { acceptLinkInput, acceptLinkUrl } from "@/lib/accept-link";

describe("accept links", () => {
  const hash = "a".repeat(56);

  it("accepts invite and recovery tokens only", () => {
    expect(acceptLinkInput.safeParse({ token_hash: hash, type: "invite" }).success).toBe(true);
    expect(acceptLinkInput.safeParse({ token_hash: hash, type: "recovery" }).success).toBe(true);
    for (const type of ["magiclink", "email_change", "signup", "", undefined]) expect(acceptLinkInput.safeParse({ token_hash: hash, type }).success).toBe(false);
  });

  it("rejects malformed tokens", () => {
    for (const token_hash of ["", "short", "x".repeat(129), `${hash}&type=invite`, `${hash} `, "<script>", undefined])
      expect(acceptLinkInput.safeParse({ token_hash, type: "invite" }).success).toBe(false);
  });

  it("builds the link on the given site", () => {
    expect(acceptLinkUrl("https://os.gufi.io", hash, "invite")).toBe(`https://os.gufi.io/auth/accept?token_hash=${hash}&type=invite`);
  });
});
