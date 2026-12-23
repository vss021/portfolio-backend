/**
 * Onboarding emails: demo invitation, approval, sign-in details (src/mail).
 * The SMTP mailer is mocked in tests/setup.ts.
 */
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { demoScheduled, renderMail } from "@/mail";
import { Lead } from "@/modules/leads/lead.model";
import { mailer } from "@/shared/infra/mailer";

import { API, app, clearDb, makeSuperAdmin, startDb, stopDb } from "../support/factories";

type Agent = Awaited<ReturnType<typeof makeSuperAdmin>>;
interface Sent {
  to: string;
  subject: string;
  html: string;
  text: string;
}

const send = vi.mocked(mailer.send);
const sent = (): Sent[] => send.mock.calls.map(([m]) => m as Sent);

const booking = {
  name: "Jane <b>Prospect</b>",
  email: "jane@prospect.test",
  portfolioName: "Jane Designs",
  consent: true,
  timezone: "Asia/Kolkata",
};

let ops: Agent;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  ops = await makeSuperAdmin();
  send.mockClear();
});

const createLead = async () => {
  await request(app).post(`${API}/public/demo-requests`).send(booking);
  return String((await Lead.findOne({ email: booking.email }).lean())!._id);
};
const move = (id: string, body: Record<string, unknown>) =>
  ops.patch(`${API}/admin/leads/${id}/stage`).send(body);
/** Accepts the invitation found in the (mocked) approval email. */
const accept = (id: string) => {
  const token = sent()
    .map((m) => /\/invite\/([a-f0-9]{64})/.exec(m.text)?.[1])
    .filter(Boolean)
    .at(-1);
  if (!token) throw new Error(`no invitation emailed for lead ${id}`);
  return request(app).post(`${API}/public/invitations/${token}/accept`).send({ password: "Chosen-Passw0rd" });
};
const emailNotes = async (id: string) =>
  ((await Lead.findById(id).lean())?.activities ?? []).filter((a) => a.type === "email").map((a) => a.note);

const toDemo = async (id: string) => {
  await move(id, { stage: "contacted", note: "Called" });
  return move(id, {
    stage: "demo",
    demo: { scheduledAt: "2030-01-01T10:00:00Z", meetingUrl: "https://meet.example/abc" },
  });
};

describe("onboarding emails", () => {
  it("entering Demo emails the invitation with time and meeting link, and logs it", async () => {
    const id = await createLead();
    expect((await toDemo(id)).status).toBe(200);

    const [mail] = sent();
    expect(mail).toMatchObject({ to: booking.email, subject: "Your portfolio demo is scheduled" });
    expect(mail!.html).toContain("https://meet.example/abc");
    expect(mail!.html).toContain("(Asia/Kolkata)"); // shown in the prospect's zone
    expect(mail!.html).toContain("Jane &lt;b&gt;Prospect&lt;/b&gt;"); // data is escaped
    expect(mail!.html).not.toContain("<b>Prospect</b>");
    expect(mail!.text).toContain("Meeting link:  https://meet.example/abc");
    expect(await emailNotes(id)).toEqual([`Demo invitation emailed to ${booking.email}`]);
  });

  it("changing the demo time or link sends an update; other edits do not", async () => {
    const id = await createLead();
    await toDemo(id);
    send.mockClear();

    await ops.patch(`${API}/admin/leads/${id}`).send({ demo: { outcome: "Prep notes" } });
    expect(sent()).toHaveLength(0);

    await ops.patch(`${API}/admin/leads/${id}`).send({ demo: { meetingUrl: "https://meet.example/new" } });
    expect(sent()[0]).toMatchObject({ subject: "Updated: your portfolio demo" });
    expect(sent()[0]!.html).toContain("https://meet.example/new");
  });

  it("approval emails an Accept invitation link; accepting emails a confirmation without credentials", async () => {
    const id = await createLead();
    await toDemo(id);
    await move(id, { stage: "approved", demo: { status: "completed", outcome: "Great" } });
    const invite = sent().at(-1)!;
    expect(invite).toMatchObject({ to: booking.email, subject: "You're approved! Accept your invitation" });
    expect(invite.html).toContain("Accept invitation");
    expect(invite.html).toMatch(/href="https?:\/\/[^"]+\/invite\/[a-f0-9]{64}"/);
    expect(await emailNotes(id)).toContain(`Invitation emailed to ${booking.email}`);

    const res = await accept(id);
    expect(res.status).toBe(201);
    expect(res.body.data.emailed).toBe(true);

    const welcome = sent().at(-1)!;
    expect(welcome).toMatchObject({ to: booking.email, subject: "Your Jane Designs dashboard is ready" });
    // The client chose their password on the invitation page: it is never emailed.
    for (const body of [welcome.html, welcome.text]) {
      expect(body).not.toMatch(/Tmp-|Temporary password/i);
      expect(body).not.toContain("Chosen-Passw0rd");
    }
    expect(welcome.html).toMatch(/href="https?:\/\/[^"]+\/login"/);
    expect(await emailNotes(id)).toEqual(
      expect.arrayContaining([`Workspace confirmation emailed to ${booking.email}`]),
    );
  });

  it("a mail failure never blocks the stage change or provisioning; it is logged on the lead", async () => {
    const id = await createLead();
    send.mockRejectedValue(new Error("SMTP down"));
    try {
      expect((await toDemo(id)).status).toBe(200);
      expect((await Lead.findById(id).lean())?.stage).toBe("demo");
      expect((await emailNotes(id))[0]).toMatch(/could not be emailed/);

      await move(id, { stage: "approved", demo: { status: "completed", outcome: "Great" } });
      expect((await emailNotes(id)).at(-1)).toMatch(/^Invitation could not be emailed/);
      const res = await accept(id);
      expect(res.status).toBe(201);
      expect(res.body.data.emailed).toBe(false);
      expect((await Lead.findById(id).lean())?.stage).toBe("completed");
    } finally {
      send.mockReset();
      send.mockResolvedValue(undefined);
    }
  });

  it("a resumed lead is not re-invited", async () => {
    const id = await createLead();
    await toDemo(id);
    await move(id, { stage: "on_hold", reason: "Travelling" });
    send.mockClear();
    expect((await move(id, { stage: "demo" })).status).toBe(200);
    expect(sent()).toHaveLength(0);
  });
});

describe("mail templates", () => {
  it("never renders non-http links", () => {
    const mail = renderMail(demoScheduled, {
      name: "A",
      portfolioName: "B",
      scheduledAt: new Date("2030-01-01T10:00:00Z"),
      meetingUrl: "javascript:alert(1)",
    });
    expect(mail.html).not.toContain('href="javascript:');
    expect(mail.html).toContain("(UTC)"); // no zone → UTC
  });
});
