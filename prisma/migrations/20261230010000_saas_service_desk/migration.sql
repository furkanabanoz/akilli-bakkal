-- CreateEnum
CREATE TYPE "SaasSupportStatus" AS ENUM ('OPEN', 'WAITING_CUSTOMER', 'CLOSED');

-- CreateEnum
CREATE TYPE "SaasSupportPriority" AS ENUM ('NORMAL', 'HIGH', 'URGENT');

-- CreateTable
CREATE TABLE "SaasSupportTicket" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "subject" VARCHAR(160) NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "status" "SaasSupportStatus" NOT NULL DEFAULT 'OPEN',
    "priority" "SaasSupportPriority" NOT NULL DEFAULT 'NORMAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaasSupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaasSupportMessage" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "ownerId" TEXT,
    "adminId" TEXT,
    "body" VARCHAR(4000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaasSupportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaasAnnouncement" (
    "id" TEXT NOT NULL,
    "storeId" TEXT,
    "adminId" TEXT NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "SaasAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SaasSupportTicket_storeId_updatedAt_idx" ON "SaasSupportTicket"("storeId", "updatedAt");

-- CreateIndex
CREATE INDEX "SaasSupportTicket_status_updatedAt_idx" ON "SaasSupportTicket"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "SaasSupportMessage_ticketId_createdAt_idx" ON "SaasSupportMessage"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "SaasAnnouncement_storeId_publishedAt_idx" ON "SaasAnnouncement"("storeId", "publishedAt");

-- AddForeignKey
ALTER TABLE "SaasSupportTicket" ADD CONSTRAINT "SaasSupportTicket_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasSupportTicket" ADD CONSTRAINT "SaasSupportTicket_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasSupportMessage" ADD CONSTRAINT "SaasSupportMessage_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SaasSupportTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasSupportMessage" ADD CONSTRAINT "SaasSupportMessage_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasSupportMessage" ADD CONSTRAINT "SaasSupportMessage_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "SaasPlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasAnnouncement" ADD CONSTRAINT "SaasAnnouncement_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasAnnouncement" ADD CONSTRAINT "SaasAnnouncement_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "SaasPlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Guard direct API access; application auth and store scoping occur server-side.
ALTER TABLE "SaasSupportMessage" ADD CONSTRAINT "SaasSupportMessage_one_author" CHECK (("ownerId" IS NULL) <> ("adminId" IS NULL));
DO $guard$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['SaasSupportTicket','SaasSupportMessage','SaasAnnouncement'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC',t);
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I',t,r);
   END IF;
  END LOOP;
 END LOOP;
END $guard$;
