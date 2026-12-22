export default async function teardown() {
  const response = await fetch("http://127.0.0.1:3101/__test-cleanup", {
    method: "POST",
  });
  if (!response.ok) throw Error("No se pudo limpiar la base MongoDB sintética");
}
