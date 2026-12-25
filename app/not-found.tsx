import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1>The last train to this page has left</h1>
      <p className="lede">There is nothing at this address. You can still get home.</p>
      <p className="actions"><Link className="button" href="/">Go home</Link></p>
    </>
  );
}
