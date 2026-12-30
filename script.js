const MODRINTH_API = "https://api.modrinth.com/v2";

const modButtons = [...document.querySelectorAll("[data-modrinth]")];
const shaderButtons = [...document.querySelectorAll("[data-shader]")];

const statusEl = document.getElementById("download-status");
const versionInput = document.getElementById("mc-version");
const fabricInstallerButton = document.getElementById(
  "download-fabric-installer",
);

function setUnavailable(button, message, fallbackUrl) {
  button.textContent = message;

  if (fallbackUrl) {
    button.href = fallbackUrl;
    button.target = "_blank";
    button.rel = "noopener noreferrer";
    button.removeAttribute("aria-disabled");
    button.style.opacity = "";
    button.style.pointerEvents = "";
  } else {
    button.removeAttribute("href");
    button.setAttribute("aria-disabled", "true");
    button.style.opacity = ".55";
    button.style.pointerEvents = "none";
  }
}

async function loadLatestProject(button, gameVersion, type) {
  const slug =
    type === "shader" ? button.dataset.shader : button.dataset.modrinth;

  const projectUrl = `https://modrinth.com/${type}/${slug}/versions`;

  const params = new URLSearchParams({
    include_changelog: "false",
  });

  // Only apply loader filtering to Fabric mods.
  if (type === "mod") {
    params.set("loaders", JSON.stringify(["fabric"]));
  }

  // Apply Minecraft version filtering to both mods and shaders.
  if (gameVersion) {
    params.set("game_versions", JSON.stringify([gameVersion]));
  }

  button.textContent = "Checking…";
  button.setAttribute("aria-disabled", "true");
  button.style.pointerEvents = "none";

  try {
    const response = await fetch(
      `${MODRINTH_API}/project/${encodeURIComponent(slug)}/version?${params}`,
    );

    if (!response.ok) {
      throw new Error(`Modrinth returned ${response.status}`);
    }

    const versions = await response.json();

    const latest = versions.find(
      (version) =>
        version.version_type === "release" &&
        Array.isArray(version.files) &&
        version.files.length > 0,
    );

    if (!latest) {
      setUnavailable(button, "No matching release", projectUrl);
      return false;
    }

    const file = latest.files.find((f) => f.primary) || latest.files[0];

    button.href = file.url;
    button.target = "_blank";
    button.rel = "noopener noreferrer";
    button.removeAttribute("aria-disabled");
    button.style.opacity = "";
    button.style.pointerEvents = "";

    button.textContent = `Download ${latest.version_number}`;

    button.title = `${file.filename} • Supports Minecraft ${latest.game_versions.join(", ")}`;

    return true;
  } catch (error) {
    console.error(`Failed to load ${slug}:`, error);

    setUnavailable(button, "Open versions ↗", projectUrl);

    return false;
  }
}

async function loadFabricInstaller() {
  fabricInstallerButton.textContent = "Checking…";
  fabricInstallerButton.setAttribute("aria-disabled", "true");

  try {
    const response = await fetch(
      "https://meta.fabricmc.net/v2/versions/installer",
    );

    if (!response.ok) {
      throw new Error("Fabric metadata unavailable");
    }

    const installers = await response.json();

    const latest = installers.find((item) => item.stable) || installers[0];

    if (!latest) {
      throw new Error("No installer release found");
    }

    const version = encodeURIComponent(latest.version);

    const url = `https://maven.fabricmc.net/net/fabricmc/fabric-installer/${version}/fabric-installer-${version}.jar`;

    fabricInstallerButton.href = url;
    fabricInstallerButton.target = "_blank";
    fabricInstallerButton.rel = "noopener noreferrer";
    fabricInstallerButton.removeAttribute("aria-disabled");
    fabricInstallerButton.style.opacity = "";
    fabricInstallerButton.style.pointerEvents = "";

    fabricInstallerButton.textContent = `Download ${latest.version}`;
    fabricInstallerButton.title =
      "Latest stable universal Fabric Installer JAR";
  } catch (error) {
    console.error("Fabric Installer error:", error);

    setUnavailable(
      fabricInstallerButton,
      "Open installer page ↗",
      "https://fabricmc.net/use/installer/",
    );
  }
}

async function refreshDownloads() {
  const gameVersion = versionInput.value.trim();

  const totalButtons = modButtons.length + shaderButtons.length;

  statusEl.textContent = gameVersion
    ? `Finding compatible mods and shaderpacks for Minecraft ${gameVersion}…`
    : "Finding the latest stable mods and shaderpacks…";

  const [modResults, shaderResults] = await Promise.all([
    Promise.all(
      modButtons.map((button) => loadLatestProject(button, gameVersion, "mod")),
    ),

    Promise.all(
      shaderButtons.map((button) =>
        loadLatestProject(button, gameVersion, "shader"),
      ),
    ),
  ]);

  const allResults = [...modResults, ...shaderResults];

  const found = allResults.filter(Boolean).length;

  statusEl.textContent = gameVersion
    ? `${found} of ${totalButtons} compatible downloads found for Minecraft ${gameVersion}.`
    : `${found} of ${totalButtons} latest stable downloads found. Enter your Minecraft version to filter compatibility.`;
}

// Apply selected Minecraft version.
document
  .getElementById("apply-version")
  .addEventListener("click", refreshDownloads);

versionInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    refreshDownloads();
  }
});

// Initial loading.
refreshDownloads();
loadFabricInstaller();

document
  .getElementById("download-all-mods")
  .addEventListener("click", async function () {
    const button = this;
    const gameVersion = versionInput.value.trim();
    if (!gameVersion) {
      statusEl.textContent =
        "Please enter your Minecraft version before downloading the ZIP.";

      versionInput.focus();
      return;
    }

    button.disabled = true;

    try {
      button.textContent = "Preparing ZIP…";

      // Refresh compatible mod download links.
      await refreshDownloads();

      const availableMods = modButtons.filter(
        (mod) => mod.href && mod.textContent.startsWith("Download "),
      );

      if (availableMods.length === 0) {
        statusEl.textContent = "No compatible mods found.";
        return;
      }

      if (typeof JSZip === "undefined") {
        throw new Error("JSZip library not loaded.");
      }

      const zip = new JSZip();
      let successful = 0;
      const failed = [];

      // Download each mod and add it to the ZIP.
      for (let i = 0; i < availableMods.length; i++) {
        const mod = availableMods[i];
        const slug = mod.dataset.modrinth;

        button.textContent = `Downloading ${i + 1}/${availableMods.length}…`;

        statusEl.textContent = `Adding ${slug} to ZIP…`;

        try {
          const response = await fetch(mod.href);

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }

          const blob = await response.blob();

          // Use the original JAR filename where possible.
          const filename = decodeURIComponent(
            new URL(mod.href).pathname.split("/").pop(),
          );

          zip.file(filename, blob);

          successful++;
        } catch (error) {
          console.error(`Failed to download ${slug}:`, error);
          failed.push(slug);
        }
      }

      if (successful === 0) {
        throw new Error("None of the mod files could be downloaded.");
      }

      button.textContent = "Creating ZIP…";
      statusEl.textContent = `Compressing ${successful} mod files…`;

      // Generate a single ZIP file.
      const zipBlob = await zip.generateAsync(
        {
          type: "blob",
          compression: "STORE",
        },
        (metadata) => {
          statusEl.textContent = `Creating ZIP: ${Math.round(metadata.percent)}%`;
        },
      );

      // Download ZIP.
      const zipUrl = URL.createObjectURL(zipBlob);
      const downloadLink = document.createElement("a");

      downloadLink.href = zipUrl;
      downloadLink.download = `AJ-SMP-Fabric-Mods-${gameVersion}.zip`;

      document.body.appendChild(downloadLink);
      downloadLink.click();
      downloadLink.remove();

      setTimeout(() => URL.revokeObjectURL(zipUrl), 60000);

      statusEl.textContent = failed.length
        ? `ZIP created with ${successful} mods. Failed: ${failed.join(", ")}.`
        : `Successfully packaged all ${successful} mods into one ZIP!`;
    } catch (error) {
      console.error("ZIP creation error:", error);
      statusEl.textContent = `ZIP creation failed: ${error.message}`;
    } finally {
      button.disabled = false;
      button.textContent = "⬇ Download All Mods";
    }
  });
