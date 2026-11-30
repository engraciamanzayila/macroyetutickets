export async function officialLogoDataUrl(background: "light" | "dark" = "light"): Promise<string> {
  const response = await fetch(background === "dark" ? "/brand/my-tickets-logo-dark.png" : "/brand/my-tickets-logo-light.png");
  if (!response.ok) throw new Error("Logótipo oficial MY Tickets indisponível.");
  const blob = await response.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Não foi possível carregar o logótipo oficial."));
    reader.readAsDataURL(blob);
  });
}
