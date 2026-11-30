// Invite a person to a workspace, or change their role.
//
//   npm run invite -- --org gufi --email person@example.com --role project_manager [--name "Full Name"] [--title "Designer"]
//
// Options:
//   --link          Don't email: print a personal invite link to send yourself (WhatsApp, etc.). It opens
//                   /auth/accept, where nothing is used up until the person presses "Join Güfi OS".
//                   Re-run it for a fresh link if one expired (people who never set a password get a
//                   new one; people who did get a "set your password" link).
//   --link-partner  Link the person's partner record (same email) to their account.
//   --site <origin> The app's URL used in links (default https://os.gufi.io).
//
// Roles: admin, project_manager, team, finance, marketing (see src/lib/roles.ts).
import { acceptLinkUrl } from "../src/lib/accept-link";
import { adminClient, arg, findUser, inviteOrFind, parseRole, siteArg } from "./_admin";

const flag = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  const slug = arg("org");
  const email = arg("email")?.trim().toLowerCase();
  const role = parseRole(arg("role"));
  if (!slug || !email) {
    console.error("Usage: npm run invite -- --org <slug> --email <email> --role <role> [--name <full name>] [--title <job title>] [--link] [--link-partner] [--site <origin>]");
    process.exit(1);
  }
  const site = siteArg();
  const supabase = adminClient();
  const { data: org, error: orgError } = await supabase.from("organizations").select("id, name").eq("slug", slug).maybeSingle();
  if (orgError) throw orgError;
  if (!org) {
    console.error(`No organization with slug "${slug}". Run npm run bootstrap first.`);
    process.exit(1);
  }

  let userId: string;
  let link: string | null = null;
  if (flag("link")) {
    const existing = await findUser(supabase, email);
    const type = existing ? "recovery" : "invite";
    const { data, error } = await supabase.auth.admin.generateLink(
      type === "invite" ? { type, email, options: { data: arg("name") ? { full_name: arg("name") } : undefined } } : { type, email },
    );
    if (error) throw error;
    userId = data.user.id;
    link = acceptLinkUrl(site, data.properties.hashed_token, type);
  } else {
    const user = await inviteOrFind(supabase, email, arg("name"), site);
    userId = user.id;
    console.log(user.invited ? `Invitation emailed to ${email}` : `${email} already has an account`);
  }

  const { error } = await supabase
    .from("memberships")
    .upsert({ organization_id: org.id, user_id: userId, role, title: arg("title") ?? null }, { onConflict: "organization_id,user_id" });
  if (error) throw error;
  console.log(`${email} is ${role} in ${org.name}`);

  if (flag("link-partner")) {
    const { data: partners, error: pError } = await supabase.from("partners").update({ user_id: userId }).eq("organization_id", org.id).eq("email", email).select("full_name");
    if (pError) throw pError;
    console.log(partners?.length ? `Linked partner record: ${partners.map((p) => p.full_name).join(", ")}` : "No partner record with that email");
  }
  if (link) console.log(`\nPersonal link for ${email} (send it now; it expires per Supabase's email link expiry):\n${link}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
