// Commercial portal « Mes RDV »: the same page as the client admin's
// (app/client/portal/meetings): same list, same side panel, same actions
// (avis, absence, new date, cancellation). The list holds the RDV assigned to
// the commercial (lib/client-portal/use-meetings reads the role), and the
// routes behind check the RDV is theirs (lib/client-portal/meeting-access.server).
export { default } from "@/app/client/portal/meetings/page";
