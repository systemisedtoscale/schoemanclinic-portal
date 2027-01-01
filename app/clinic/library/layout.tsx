/** The library is read here, not printed: on paper its screens hold one line instead of their text. */
export default function LibraryLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="print:hidden">{children}</div>
      <p className="type-body hidden print:block">The clinical library is read in Clinic Hub and is not printed.</p>
    </>
  );
}
