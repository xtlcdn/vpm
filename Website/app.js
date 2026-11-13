import {
  baseLayerLuminance,
  StandardLuminance,
  accentBaseColor,
  SwatchRGB,
} from 'https://unpkg.com/@fluentui/web-components@2.6.1';
import { createUnityPackage, downloadUnityPackage } from './vpai_creator.js';

const INDEX_JSON_PATH = './index.json';

let LISTING_URL = '';
const PACKAGES = {};

const setTheme = () => {
  const prefersDarkMode = window.matchMedia('(prefers-color-scheme: dark)').matches;
  baseLayerLuminance.setValueFor(
    document.documentElement,
    prefersDarkMode ? StandardLuminance.DarkMode : StandardLuminance.LightMode,
  );
  accentBaseColor.setValueFor(document.documentElement, SwatchRGB.create(0.83, 0.47, 0));
};

const asObject = (value) => (typeof value === 'object' && value !== null ? value : {});
const getField = (value, ...keys) => {
  const obj = asObject(value);
  const foundKey = keys.find((key) => obj[key] !== undefined && obj[key] !== null);
  return foundKey ? obj[foundKey] : undefined;
};

const resolveUrl = (url, baseUrl) => {
  if (!url) return null;
  try {
    return new URL(url, baseUrl).toString();
  } catch (error) {
    console.error(`Failed to resolve URL "${url}" against "${baseUrl}".`, error);
    return null;
  }
};

const renderPackageExternalLink = (container, element, url) => {
  const externalLink = element;
  if (!url) {
    container.classList.add('hidden');
    externalLink.href = '#';
    return;
  }

  container.classList.remove('hidden');
  externalLink.href = url;
};

const getAuthorData = (author) => {
  if (typeof author === 'string') {
    return { name: author, email: '', url: '' };
  }
  const normalized = asObject(author);
  return {
    name: normalized.name ?? 'Unknown',
    email: normalized.email ?? '',
    url: normalized.url ?? '',
  };
};

const sanitizeFileName = (value) => value.replace(/[[\]/\\?%*:|"<>]/g, '_');

const getVersionComparator = (semverLibrary) => (a, b) => {
  const aValid = semverLibrary.valid(a);
  const bValid = semverLibrary.valid(b);

  if (aValid && bValid) return semverLibrary.rcompare(a, b);
  if (aValid) return -1;
  if (bValid) return 1;
  return b.localeCompare(a, undefined, { numeric: true });
};

const getDefaultVersion = (versionList, semverLibrary) => {
  const stableVersions = versionList
    .filter((version) => semverLibrary.valid(version) && !semverLibrary.prerelease(version))
    .sort(getVersionComparator(semverLibrary));
  if (stableVersions.length > 0) return stableVersions[0];

  const validVersions = versionList
    .filter((version) => semverLibrary.valid(version))
    .sort(getVersionComparator(semverLibrary));
  if (validVersions.length > 0) return validVersions[0];

  return [...versionList]
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? null;
};

const buildPackageIndex = (packages, semverLibrary, listingJsonUrl) => {
  const packageIndex = {};
  Object.entries(asObject(packages)).forEach(([packageId, packageData]) => {
    const versions = asObject(packageData.versions);
    const versionList = Object.keys(versions);
    if (versionList.length === 0) return;

    const sortedVersions = [...versionList].sort(getVersionComparator(semverLibrary));
    const latestStableVersion = getDefaultVersion(versionList, semverLibrary) ?? sortedVersions[0];
    const latestUnstableVersion = sortedVersions.find(
      (version) => semverLibrary.valid(version) && semverLibrary.prerelease(version),
    ) ?? null;
    const selectedVersion = latestStableVersion;

    packageIndex[packageId] = {
      id: packageId,
      versions: Object.fromEntries(
        Object.entries(versions).map(([version, value]) => {
          const versionInfo = asObject(value);
          return [version, {
            ...versionInfo,
            author: getAuthorData(versionInfo.author),
            url: resolveUrl(versionInfo.url, listingJsonUrl),
            displayName: versionInfo.displayName ?? packageId,
            description: versionInfo.description ?? '',
            keywords: Array.isArray(versionInfo.keywords) ? versionInfo.keywords : [],
            dependencies: asObject(versionInfo.vpmDependencies),
            changelogUrl: resolveUrl(
              getField(versionInfo, 'changelogUrl', 'changelogURL'),
              listingJsonUrl,
            ),
            documentationUrl: resolveUrl(
              getField(
                versionInfo,
                'documentationUrl',
                'documentationURL',
                'docsUrl',
                'docsURL',
              ),
              listingJsonUrl,
            ),
            version,
            packageId,
          }];
        }),
      ),
      sortedVersions,
      latestStableVersion,
      latestUnstableVersion,
      selectedVersion,
    };
  });
  return packageIndex;
};

(() => {
  setTheme();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', setTheme);

  const semverLibrary = window.semver;
  if (!semverLibrary) {
    throw new Error('Semver library was not loaded from unpkg.');
  }

  const packageGrid = document.getElementById('packageGrid');
  const packageRowTemplate = document.getElementById('packageRowTemplate');
  const searchInput = document.getElementById('searchInput');
  const addListingToVccHelp = document.getElementById('addListingToVccHelp');
  const addListingToVccHelpClose = document.getElementById('addListingToVccHelpClose');
  const listingUrlFields = document.querySelectorAll('.listing-url-field');

  const rowMoreMenu = document.getElementById('rowMoreMenu');
  const rowMoreMenuDownload = document.getElementById('rowMoreMenuDownload');
  const rowMoreMenuDownloadInstaller = document.getElementById('rowMoreMenuDownloadInstaller');
  let activeMenuPackageId = null;

  const packageInfoModal = document.getElementById('packageInfoModal');
  const packageInfoModalClose = document.getElementById('packageInfoModalClose');
  const packageInfoName = document.getElementById('packageInfoName');
  const packageInfoId = document.getElementById('packageInfoId');
  const packageInfoVersionSelect = document.getElementById('packageInfoVersionSelect');
  const packageInfoDescription = document.getElementById('packageInfoDescription');
  const packageInfoAuthor = document.getElementById('packageInfoAuthor');
  const packageInfoAuthorText = document.getElementById('packageInfoAuthorText');
  const packageInfoDependencies = document.getElementById('packageInfoDependencies');
  const packageInfoKeywords = document.getElementById('packageInfoKeywords');
  const packageInfoLicense = document.getElementById('packageInfoLicense');
  const packageInfoLicenseText = document.getElementById('packageInfoLicenseText');
  const packageInfoChangeLog = document.getElementById('packageInfoChangeLog');
  const packageInfoDocumentation = document.getElementById('packageInfoDocumentation');
  const packageInfoDownloadZip = document.getElementById('packageInfoDownloadZip');
  const packageInfoDownloadInstaller = document.getElementById('packageInfoDownloadInstaller');
  const packageInfoDownloadInstallerLabel = document.getElementById('packageInfoDownloadInstallerLabel');

  let activeInfoPackageId = null;
  let packagesLoaded = false;
  let lastAppliedHash = null;
  const packageTypeCache = {};

  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const packageHash = (packageId, version) => `#${encodeURIComponent(packageId)}${version ? `@${encodeURIComponent(version)}` : ''}`;
  const selectedPackageHash = (packageId) => {
    const packageData = PACKAGES[packageId];
    const version = packageData.selectedVersion === packageData.latestStableVersion
      ? null
      : packageData.selectedVersion;
    return packageHash(packageId, version);
  };

  // Fluent updates its option list asynchronously after the children change.
  packageInfoVersionSelect.shadowRoot?.querySelector('slot:not([name])')
    ?.addEventListener('slotchange', () => {
      if (activeInfoPackageId) {
        packageInfoVersionSelect.value = PACKAGES[activeInfoPackageId].selectedVersion;
      }
    });

  const getSelectedVersionInfo = (packageId) => {
    const packageInfo = PACKAGES[packageId];
    if (!packageInfo) return null;
    const { selectedVersion } = packageInfo;
    return packageInfo.versions[selectedVersion] ?? null;
  };

  const getLatestStableVersionInfo = (packageId) => {
    const packageInfo = PACKAGES[packageId];
    if (!packageInfo) return null;
    const { latestStableVersion } = packageInfo;
    return packageInfo.versions[latestStableVersion] ?? null;
  };

  const getPackageType = (packageId, visited = new Set()) => {
    if (packageTypeCache[packageId]) return packageTypeCache[packageId];
    if (visited.has(packageId)) return 'Any';
    visited.add(packageId);

    const versionInfo = getLatestStableVersionInfo(packageId);
    if (!versionInfo) return 'Any';
    const dependencyIds = Object.keys(asObject(versionInfo.dependencies));
    let hasAvatarDependency = false;
    if (dependencyIds.includes('com.vrchat.worlds')) {
      packageTypeCache[packageId] = 'World';
      return 'World';
    }
    if (dependencyIds.includes('com.vrchat.avatars')) {
      hasAvatarDependency = true;
    }
    const hasWorldDependency = dependencyIds.some((dependencyId) => {
      if (!PACKAGES[dependencyId]) return false;
      const dependencyType = getPackageType(dependencyId, new Set(visited));
      if (dependencyType === 'Avatar') {
        hasAvatarDependency = true;
      }
      return dependencyType === 'World';
    });
    if (hasWorldDependency) {
      packageTypeCache[packageId] = 'World';
      return 'World';
    }

    const resolvedType = hasAvatarDependency ? 'Avatar' : 'Any';
    packageTypeCache[packageId] = resolvedType;
    return resolvedType;
  };

  const downloadZipForVersion = (versionInfo) => {
    if (!versionInfo?.url) return false;
    const { pathname } = new URL(versionInfo.url);
    const lastDotIndex = pathname.lastIndexOf('.');
    const extension = lastDotIndex >= 0 ? pathname.substring(lastDotIndex) : '.zip';
    const fileName = sanitizeFileName(`${versionInfo.displayName}-${versionInfo.version}${extension}`);
    const anchor = document.createElement('a');
    anchor.href = versionInfo.url;
    anchor.download = fileName;
    anchor.click();
    return true;
  };

  const downloadInstallerForVersion = async (versionInfo) => {
    const installerContent = await createUnityPackage({
      vpmRepositories: [LISTING_URL],
      vpmDependencies: { [versionInfo.packageId]: versionInfo.version },
    });
    const installerFileName = sanitizeFileName(
      `${versionInfo.displayName}-${versionInfo.version}-installer.unitypackage`,
    );
    downloadUnityPackage(installerContent, installerFileName);
  };

  const updateListingUrlFields = (url) => {
    LISTING_URL = url;
    listingUrlFields.forEach((field) => {
      field.value = url;
    });
  };

  const renderPackageKeywords = (keywords = []) => {
    if (keywords.length === 0) {
      packageInfoKeywords.parentElement.classList.add('hidden');
      return;
    }

    packageInfoKeywords.parentElement.classList.remove('hidden');
    packageInfoKeywords.innerHTML = '';
    keywords.forEach((keyword) => {
      const keywordDiv = document.createElement('div');
      keywordDiv.classList.add('me-2', 'mb-2', 'badge');
      keywordDiv.textContent = keyword;
      packageInfoKeywords.appendChild(keywordDiv);
    });
  };

  const renderPackageLicense = (license, licensesUrl) => {
    if (!license && !licensesUrl) {
      packageInfoLicense.parentElement.classList.add('hidden');
      return;
    }

    packageInfoLicense.parentElement.classList.remove('hidden');
    const text = license ?? 'See License';
    if (licensesUrl) {
      packageInfoLicense.classList.remove('hidden');
      packageInfoLicenseText.classList.add('hidden');
      packageInfoLicense.textContent = text;
      packageInfoLicense.href = licensesUrl;
    } else {
      packageInfoLicense.classList.add('hidden');
      packageInfoLicenseText.classList.remove('hidden');
      packageInfoLicenseText.textContent = text;
    }
  };

  const renderPackageDependencies = (dependencies) => {
    packageInfoDependencies.innerHTML = '';
    Object.entries(asObject(dependencies)).forEach(([name, version]) => {
      const depRow = document.createElement('li');
      depRow.classList.add('mb-2');
      const dependencyLink = document.createElement('a');
      const isInternalPackage = hasOwn(PACKAGES, name);
      dependencyLink.textContent = name;
      if (isInternalPackage) {
        dependencyLink.href = selectedPackageHash(name);
      } else {
        dependencyLink.href = `https://vpm-catalog.vercel.app/packages/${encodeURIComponent(name)}`;
        dependencyLink.target = '_blank';
        dependencyLink.rel = 'noopener noreferrer';
      }

      depRow.appendChild(dependencyLink);
      depRow.appendChild(document.createTextNode(` @ v${version}`));
      packageInfoDependencies.appendChild(depRow);
    });
  };

  const modalControl = packageInfoModal.shadowRoot?.querySelector('.control');
  if (modalControl) {
    modalControl.style.maxHeight = '90%';
    modalControl.style.transition = 'height 0.2s ease-in-out';
    modalControl.style.overflowY = 'hidden';
  }

  const updatePackageInfoModalHeight = () => {
    setTimeout(() => {
      const height = packageInfoModal.querySelector('.col').clientHeight;
      modalControl?.style.setProperty('--dialog-height', `${height + 14}px`);
    }, 1);
  };

  function renderPackageInfo(packageId) {
    const packageData = PACKAGES[packageId];
    const selectedVersionInfo = getSelectedVersionInfo(packageId);
    if (!packageData || !selectedVersionInfo) {
      console.error(`Did not find package or selected version for ${packageId}.`, PACKAGES);
      return;
    }

    packageInfoName.textContent = selectedVersionInfo.displayName ?? packageId;
    packageInfoId.textContent = packageId;
    packageInfoDescription.textContent = selectedVersionInfo.description ?? '';
    if (selectedVersionInfo.author.url) {
      packageInfoAuthorText.textContent = '';
      packageInfoAuthorText.classList.add('hidden');
      packageInfoAuthor.textContent = selectedVersionInfo.author.name ?? 'Unknown';
      packageInfoAuthor.href = selectedVersionInfo.author.url;
      packageInfoAuthor.classList.remove('hidden');
    } else if (selectedVersionInfo.author.email) {
      packageInfoAuthorText.textContent = '';
      packageInfoAuthorText.classList.add('hidden');
      packageInfoAuthor.textContent = selectedVersionInfo.author.name ?? 'Unknown';
      packageInfoAuthor.href = `mailto:${selectedVersionInfo.author.email}`;
      packageInfoAuthor.classList.remove('hidden');
    } else {
      packageInfoAuthorText.textContent = selectedVersionInfo.author.name ?? 'Unknown';
      packageInfoAuthorText.classList.remove('hidden');
      packageInfoAuthor.textContent = '';
      packageInfoAuthor.href = '###';
      packageInfoAuthor.classList.add('hidden');
    }

    packageInfoVersionSelect.innerHTML = '';
    packageData.sortedVersions.forEach((version) => {
      const option = document.createElement('fluent-option');
      option.value = version;
      option.textContent = version;
      if (version === packageData.selectedVersion) option.setAttribute('selected', '');
      packageInfoVersionSelect.appendChild(option);
    });
    packageInfoVersionSelect.value = packageData.selectedVersion;

    renderPackageKeywords(selectedVersionInfo.keywords);
    renderPackageLicense(selectedVersionInfo.license, selectedVersionInfo.licensesUrl);
    renderPackageExternalLink(
      packageInfoChangeLog,
      packageInfoChangeLog,
      selectedVersionInfo.changelogUrl,
    );
    renderPackageExternalLink(
      packageInfoDocumentation,
      packageInfoDocumentation,
      selectedVersionInfo.documentationUrl,
    );
    renderPackageDependencies(selectedVersionInfo.dependencies);
    updatePackageInfoModalHeight();
  }

  const applyLocation = () => {
    if (!packagesLoaded || lastAppliedHash === window.location.hash) return;
    const hash = window.location.hash;
    lastAppliedHash = hash;
    const closePackageInfo = () => {
      activeInfoPackageId = null;
      packageInfoModal.hidden = true;
    };
    if (!hash.startsWith('#')) {
      closePackageInfo();
      return;
    }

    const route = hash.slice(1);
    const separator = route.indexOf('@');
    let packageId;
    let version;
    try {
      packageId = decodeURIComponent(separator < 0 ? route : route.slice(0, separator));
      version = separator < 0 ? null : decodeURIComponent(route.slice(separator + 1));
    } catch (error) {
      console.error(`Invalid package link "${hash}".`, error);
      closePackageInfo();
      return;
    }

    if (!hasOwn(PACKAGES, packageId)) {
      console.error(`Did not find package "${packageId}" from link "${hash}".`);
      closePackageInfo();
      return;
    }
    const packageData = PACKAGES[packageId];
    let selectedVersion = version;
    switch (version) {
      case null:
      case 'stable':
      case 'latest':
        selectedVersion = packageData.latestStableVersion;
        break;
      case 'unstable':
      case 'prerelease':
      case 'pre':
      case 'next':
        selectedVersion = packageData.latestUnstableVersion;
        break;
    }
    if (!hasOwn(packageData.versions, selectedVersion)) {
      console.error(`Unknown version "${version ?? selectedVersion}" for package ${packageId}.`);
      closePackageInfo();
      return;
    }
    packageData.selectedVersion = selectedVersion;
    activeInfoPackageId = packageId;
    renderPackageInfo(packageId);
    packageInfoModal.hidden = false;
  };

  const navigateToHash = (hash) => {
    if (window.location.hash === hash) return;
    const url = new URL(window.location.href);
    url.hash = hash;
    window.history.pushState(null, '', url);
    applyLocation();
  };

  window.addEventListener('popstate', applyLocation);
  window.addEventListener('hashchange', applyLocation);

  const createPackageRow = (packageId) => {
    const packageVersionInfo = getLatestStableVersionInfo(packageId);
    if (!packageVersionInfo) return null;

    const row = packageRowTemplate.content.firstElementChild.cloneNode(true);
    row.dataset.packageName = packageVersionInfo.displayName ?? packageId;
    row.dataset.packageId = packageId;
    row.querySelector('.rowPackageName').textContent = packageVersionInfo.displayName ?? packageId;
    row.querySelector('.rowPackageDescription').textContent = packageVersionInfo.description ?? '';
    row.querySelector('.rowPackageId').textContent = packageId;
    row.querySelector('.rowPackageType').textContent = getPackageType(packageId);
    row.querySelector('.rowPackageInfoButton').dataset.packageId = packageId;
    row.querySelector('.rowMenuButton').dataset.packageId = packageId;

    return row;
  };

  const renderPackageRows = () => {
    packageGrid.querySelectorAll('.package-row').forEach((existingRow) => existingRow.remove());

    const packageIds = Object.keys(PACKAGES).sort((a, b) => {
      const packageA = getLatestStableVersionInfo(a);
      const packageB = getLatestStableVersionInfo(b);
      const nameA = (packageA?.displayName ?? a).toLowerCase();
      const nameB = (packageB?.displayName ?? b).toLowerCase();
      return nameA.localeCompare(nameB);
    });

    packageIds.forEach((packageId) => {
      const row = createPackageRow(packageId);
      if (row) packageGrid.appendChild(row);
    });
  };

  const hideRowMoreMenu = (event) => {
    if (
      event?.target
      && (rowMoreMenu.contains(event.target) || event.target.closest('.rowMenuButton'))
    ) {
      return;
    }
    document.removeEventListener('click', hideRowMoreMenu);
    rowMoreMenu.hidden = true;
  };

  const showRowMoreMenu = (anchorElement) => {
    const anchorRect = anchorElement.getBoundingClientRect();
    rowMoreMenu.style.top = `${anchorRect.bottom + window.scrollY}px`;
    rowMoreMenu.style.left = `${anchorRect.right + window.scrollX - 120}px`;
    rowMoreMenu.hidden = false;

    document.removeEventListener('click', hideRowMoreMenu);
    setTimeout(() => document.addEventListener('click', hideRowMoreMenu), 1);
  };

  searchInput.addEventListener('input', ({ target: { value = '' } }) => {
    const rows = packageGrid.querySelectorAll('.package-row');
    const normalized = value.toLowerCase();
    rows.forEach((row) => {
      const rowElement = row;
      if (value === '') {
        rowElement.style.display = 'grid';
        return;
      }

      const shouldShow = rowElement.dataset?.packageName?.toLowerCase()?.includes(normalized)
        || rowElement.dataset?.packageId?.toLowerCase()?.includes(normalized);
      rowElement.style.display = shouldShow ? 'grid' : 'none';
    });
  });

  addListingToVccHelpClose.addEventListener('click', () => {
    addListingToVccHelp.hidden = true;
  });

  document.addEventListener('click', (event) => {
    const helpButton = event.target.closest('.open-vcc-help-button');
    if (helpButton) {
      addListingToVccHelp.hidden = false;
      return;
    }

    const addToVccButton = event.target.closest('.add-listing-to-vcc-button');
    if (addToVccButton) {
      if (!LISTING_URL) {
        console.error('Listing URL is not initialized.');
        return;
      }
      window.location.assign(`vcc://vpm/addRepo?url=${encodeURIComponent(LISTING_URL)}`);
      return;
    }

    const copyButton = event.target.closest('.copy-listing-url-button');
    if (!copyButton) return;

    const container = copyButton.closest('[data-listing-url-container]');
    const urlField = container?.querySelector('.listing-url-field');
    if (!urlField) {
      console.error('Unable to locate listing URL field for copy action.');
      return;
    }

    urlField.select();
    navigator.clipboard.writeText(urlField.value);
    copyButton.appearance = 'accent';
    setTimeout(() => {
      copyButton.appearance = 'neutral';
    }, 1000);
  });

  packageGrid.addEventListener('click', (event) => {
    const menuButton = event.target.closest('.rowMenuButton');
    if (menuButton) {
      event.stopPropagation();
      const packageId = menuButton.dataset?.packageId ?? null;

      if (!rowMoreMenu.hidden && activeMenuPackageId === packageId) {
        hideRowMoreMenu();
        return;
      }

      activeMenuPackageId = packageId;
      showRowMoreMenu(menuButton);
      return;
    }

    const infoButton = event.target.closest('.rowPackageInfoButton');
    if (infoButton) {
      const packageId = infoButton.dataset?.packageId;
      if (!hasOwn(PACKAGES, packageId)) {
        console.error(`Did not find package ${packageId}.`, PACKAGES);
        return;
      }
      navigateToHash(selectedPackageHash(packageId));
    }
  });

  rowMoreMenuDownload.addEventListener('click', (event) => {
    event.stopPropagation();
    const latestStableVersionInfo = activeMenuPackageId
      ? getLatestStableVersionInfo(activeMenuPackageId)
      : null;
    if (!downloadZipForVersion(latestStableVersionInfo)) {
      console.error(`Did not find a downloadable URL for package ${activeMenuPackageId}.`);
    }
    hideRowMoreMenu();
  });

  rowMoreMenuDownloadInstaller.addEventListener('click', async (event) => {
    event.stopPropagation();
    if (rowMoreMenuDownloadInstaller.dataset.loading === 'true') return;

    const latestStableVersionInfo = activeMenuPackageId
      ? getLatestStableVersionInfo(activeMenuPackageId)
      : null;
    if (!latestStableVersionInfo) {
      console.error(`Did not find package ${activeMenuPackageId}.`, PACKAGES);
      hideRowMoreMenu();
      return;
    }

    const label = rowMoreMenuDownloadInstaller.querySelector('div');
    const initialLabel = label?.textContent ?? 'Download Installer (.unitypackage)';
    rowMoreMenuDownloadInstaller.dataset.loading = 'true';
    if (label) label.textContent = 'Building Installer...';

    try {
      await downloadInstallerForVersion(latestStableVersionInfo);
    } catch (error) {
      console.error(`Failed to build installer for ${latestStableVersionInfo.packageId}`, error);
    } finally {
      rowMoreMenuDownloadInstaller.dataset.loading = 'false';
      if (label) label.textContent = initialLabel;
      hideRowMoreMenu();
    }
  });

  packageInfoModalClose.addEventListener('click', () => {
    navigateToHash('');
  });

  packageInfoVersionSelect.addEventListener('change', ({ target }) => {
    if (!activeInfoPackageId) return;
    const selectedVersion = target.value;
    if (!hasOwn(PACKAGES[activeInfoPackageId].versions, selectedVersion)) {
      console.error(`Unknown version "${selectedVersion}" for package ${activeInfoPackageId}.`);
      return;
    }
    navigateToHash(packageHash(activeInfoPackageId, selectedVersion));
  });

  packageInfoDownloadZip.addEventListener('click', () => {
    if (!activeInfoPackageId) return;
    const selectedVersionInfo = getSelectedVersionInfo(activeInfoPackageId);
    if (!downloadZipForVersion(selectedVersionInfo)) {
      console.error(`Did not find a downloadable URL for package ${activeInfoPackageId}.`);
    }
  });

  packageInfoDownloadInstaller.addEventListener('click', async () => {
    if (!activeInfoPackageId) return;
    if (packageInfoDownloadInstaller.dataset.loading === 'true') return;
    const selectedVersionInfo = getSelectedVersionInfo(activeInfoPackageId);
    if (!selectedVersionInfo) {
      console.error(`Did not find package ${activeInfoPackageId}.`, PACKAGES);
      return;
    }

    const initialLabel = packageInfoDownloadInstallerLabel.textContent;
    packageInfoDownloadInstaller.dataset.loading = 'true';
    packageInfoDownloadInstallerLabel.textContent = 'Building Installer...';
    try {
      await downloadInstallerForVersion(selectedVersionInfo);
    } catch (error) {
      console.error(`Failed to build installer for ${selectedVersionInfo.packageId}`, error);
    } finally {
      packageInfoDownloadInstaller.dataset.loading = 'false';
      packageInfoDownloadInstallerLabel.textContent = initialLabel;
    }
  });

  (async () => {
    const listingIndexUrl = new URL(INDEX_JSON_PATH, window.location.href);
    try {
      const response = await fetch(listingIndexUrl.toString());
      if (!response.ok) {
        throw new Error(`Failed to fetch listing index: ${response.status} ${response.statusText}`);
      }

      const listing = await response.json();
      const resolvedListingUrl = resolveUrl(listing.url, listingIndexUrl.toString());
      const listingUrl = resolvedListingUrl ?? listingIndexUrl.toString();
      updateListingUrlFields(listingUrl);

      const packageIndex = buildPackageIndex(
        listing.packages,
        semverLibrary,
        listingIndexUrl.toString(),
      );
      Object.keys(PACKAGES).forEach((key) => delete PACKAGES[key]);
      Object.assign(PACKAGES, packageIndex);
      Object.keys(packageTypeCache).forEach((key) => delete packageTypeCache[key]);
      renderPackageRows();
      packagesLoaded = true;
      applyLocation();
      if (listing.name) {
        document.title = `${listing.name} - ${document.title}`;
      }
    } catch (error) {
      console.error(error);
    }
  })();
})();
