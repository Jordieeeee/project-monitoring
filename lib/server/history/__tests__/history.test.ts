import { beforeEach, describe, expect, it, vi } from "vitest";
const m=vi.hoisted(()=>({auth:vi.fn(),report:vi.fn(),list:vi.fn(),count:vi.fn(),project:vi.fn()}));
vi.mock("@/lib/auth",()=>({getCurrentUser:m.auth}));
vi.mock("@/lib/prisma",()=>({prisma:{progressReport:{findUnique:m.report,findMany:m.list,count:m.count},project:{findUnique:m.project}}}));
import { getHistoricalRecord, listHistoricalRecords } from "../queries";
beforeEach(()=>{vi.clearAllMocks();m.auth.mockResolvedValue({role:"ADMIN"});m.report.mockResolvedValue(null);m.project.mockResolvedValue({id:"p",name:"Project"});m.list.mockResolvedValue([]);m.count.mockResolvedValue(0);});
describe("retained record reads",()=>{
 it("retains review decisions, original uploader and pinned version evidence",async()=>{
  await getHistoricalRecord("historical-id");expect(m.report).toHaveBeenCalledWith(expect.objectContaining({where:{id:"historical-id",project:{deletedAt:null}},include:expect.objectContaining({reviewActions:expect.any(Object),documents:expect.any(Object),submittedBy:expect.any(Object)})}));
 });
 it("paginates all statuses and origins without changing historical records",async()=>{
  await listHistoricalRecords("p","2");expect(m.list).toHaveBeenCalledWith(expect.objectContaining({where:{projectId:"p",project:{deletedAt:null}},take:30,skip:30}));
 });
 it("performs no read after authentication rejects a retired or unauthenticated session",async()=>{
  m.auth.mockRejectedValue(new Error("Unauthorized"));await expect(getHistoricalRecord("r")).rejects.toThrow("Unauthorized");await expect(listHistoricalRecords("p")).rejects.toThrow("Unauthorized");expect(m.report).not.toHaveBeenCalled();expect(m.list).not.toHaveBeenCalled();
 });
});
