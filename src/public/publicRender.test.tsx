/**
 * @vitest-environment jsdom
 */
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import PublicSite from "./PublicSite";
import { servicePoints } from "./servicePoints";

vi.mock("../core/firebase", () => ({ functions: {} }));

const renderAt = (path: string) => {
  window.history.pushState({}, "", path);
  return renderToString(<MemoryRouter initialEntries={[path]}><PublicSite /></MemoryRouter>);
};

describe("public pages render the same facts the static HTML publishes", () => {
  it("lists every published service point in the locations directory", () => {
    const html = renderAt("/locations");
    expect(html).toContain("Alberta drilling fluids");
    expect(html).toContain("7115 48 Street SE");
    expect(html).toContain("Suite 1900");
    for (const point of servicePoints) {
      expect(html).toContain(point.city);
      for (const line of point.address) expect(html).toContain(line);
      for (const phone of point.phones) expect(html).toContain(phone.display);
    }
  });

  it("explains drilling mud and links each drilling chemical from the systems page", () => {
    const html = renderAt("/drilling-fluid-systems");
    expect(html).toContain("Drilling mud is the fluid circulated through the well");
    expect(html).toContain("What is drilling mud?");
    expect(html).not.toContain("Chemistry with a");
    expect(html).not.toContain("Product catalogue");
    expect(html).toContain("/drilling-fluid-systems/unistop");
    expect(html).toContain("lost-circulation material");
    expect(html).toContain("/drilling-fluid-systems/solublok");
    expect(html).toContain("Oil-absorbing seepage-loss material");
  });

  it("renders the US supply and category pages with links to the product pages", () => {
    const us = renderAt("/us");
    expect(us).toContain("Drilling fluids");
    expect(us).toContain("for US operators.");
    expect(us).toContain("/drilling-fluid-systems/unipac-lvd");
    expect(us).toContain("/lost-circulation-materials");
    expect(us).toContain("/drilling-fluid-lubricants");
    const lcm = renderAt("/lost-circulation-materials");
    expect(lcm).toContain("Lost circulation material (LCM)");
    for (const slug of ["unistop", "solublok", "epsealon"]) expect(lcm).toContain(`/drilling-fluid-systems/${slug}`);
    const lubricant = renderAt("/drilling-fluid-lubricants");
    expect(lubricant).toContain("Drilling fluid lubricant");
    expect(lubricant).toContain("/drilling-fluid-systems/elixir");
  });

  it("names polyanionic cellulose, PAC LV, and PAC HV on the UniPAC pages", () => {
    const lvd = renderAt("/drilling-fluid-systems/unipac-lvd");
    expect(lvd).toContain("low-viscosity polyanionic cellulose (PAC LV)");
    const hvd = renderAt("/drilling-fluid-systems/unipac-hvd");
    expect(hvd).toContain("high-viscosity polyanionic cellulose (PAC HV)");
  });

  it("describes the homepage as a Calgary drilling fluids company", () => {
    const html = renderAt("/");
    expect(html).toContain("Engineer the fluid.");
    expect(html).toContain("Calgary drilling fluids company");
    expect(html).toContain("Explore drilling mud systems and drilling chemicals");
  });
});
