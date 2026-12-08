/** One strategy of a client's mission, as GET /api/client/missions/[id]/playbook returns it. */
export interface ClientStrategy {
    id: string;
    name: string;
    icp: string;
    pitch: string;
    script: string | null;
    /** The extra script the team published. */
    additional: string;
    lists: { id: string; name: string; companies: number }[];
}
