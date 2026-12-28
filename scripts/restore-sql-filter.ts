import { StringDecoder } from "node:string_decoder";
import { Transform } from "node:stream";

// Only the managed PostgreSQL column annotation is incompatible with stock PostgreSQL.
const managedAnnotation = /^ALTER TABLE ONLY public\.\S+ ALTER COLUMN \S+ SET \(pg_attver=\d+\);\r?$/;

/** Preserve UTF-8 bytes at chunk boundaries and never filter rows of COPY data. */
export function createRestoreSqlFilter() {
  const decoder = new StringDecoder("utf8");
  let tail = "";
  let copyData = false;
  function preserve(line: string) {
    if (copyData) {
      if (/^\\\.\r?$/.test(line)) copyData = false;
      return true;
    }
    if (/^COPY .* FROM stdin;\r?$/.test(line)) copyData = true;
    return !managedAnnotation.test(line);
  }
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      const lines = (tail + decoder.write(chunk)).split("\n");
      tail = lines.pop() ?? "";
      done(null, lines.filter(preserve).map(line => line + "\n").join(""));
    },
    flush(done) {
      const last = tail + decoder.end();
      done(null, preserve(last) ? last : "");
    },
  });
}
