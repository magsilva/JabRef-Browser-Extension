# JabRef Browser Extension

> [Firefox](https://addons.mozilla.org/en-US/firefox/addon/jabref/?src=external-github) - [Chrome](https://chrome.google.com/webstore/detail/jabref-browser-extension/bifehkofibaamoeaopjglfkddgkijdlh) - [Edge](https://microsoftedge.microsoft.com/addons/detail/pgkajmkfgbehiomipedjhoddkejohfna) - [Vivaldi](https://chrome.google.com/webstore/detail/jabref-browser-extension/bifehkofibaamoeaopjglfkddgkijdlh)

Browser extension for users of the bibliographic reference manager [JabRef](https://www.jabref.org/).
It automatically identifies and extracts bibliographic information on websites and sends them to JabRef with one click.

When you find an interesting article through Google Scholar, the arXiv or journal websites, this browser extension allows you to add those references to JabRef.
The accompanying PDF is downloaded, too, and you choose where to save it.
[A wide range of publisher sites, library catalogs and databases are supported](https://www.zotero.org/support/translators).

_Please post any issues or suggestions [here on GitHub](https://github.com/JabRef/JabRef-Browser-Extension/issues)._

## Installation and Configuration

Normally, you simply install the extension from the browser store and are ready to go.

> [Firefox](https://addons.mozilla.org/en-US/firefox/addon/jabref/?src=external-github) - [Chrome](https://chrome.google.com/webstore/detail/jabref-browser-extension/bifehkofibaamoeaopjglfkddgkijdlh) - [Edge](https://microsoftedge.microsoft.com/addons/detail/pgkajmkfgbehiomipedjhoddkejohfna) - [Vivaldi](https://chrome.google.com/webstore/detail/jabref-browser-extension/bifehkofibaamoeaopjglfkddgkijdlh)

Sometimes, a manual installation is necessary (e.g. if you use the portable version of JabRef). In this case, please follow the steps described [in the user manual](https://docs.jabref.org/import-export/import/jabref-browser-extension).

## Usage

After the installation, you should be able to import bibliographic references into JabRef directly from your browser.
Just visit a publisher site or some other website containing bibliographic information (for example, [the arXiv](http://arxiv.org/list/gr-qc/pastweek?skip=0&show=5)) and click the JabRef symbol in the Firefox search bar (or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd>).

<p align="center">
  <img src="screenshots/toolbar-icon.png" alt="JabRef icon in the browser toolbar">
</p>

Once the JabRef browser extension has extracted the references and downloaded the associated PDF's, the import window of JabRef opens.

<p align="center">
  <img src="screenshots/extension-popup.png" alt="The extension popup window" width="700">
</p>

<p align="center">
  <img src="screenshots/jabref-import.png" alt="The imported entry in JabRef" width="900">
</p>

You might want to configure JabRef so that new entries are always imported in an already opened instance of JabRef.
For this, activate "Remote operation" under the Network tab in the JabRef Preferences.

### Papers that are already in your library

If your current JabRef library already contains a paper, the extension tells you so and does not send it again.

- The paper is searched by its DOI. If it has none, or no entry has this DOI, an entry with the same title and authors counts as the same paper, even if that entry has a different DOI or year.
- Only entries of the same type are compared. For example, an `article` is imported even if your library contains the same paper as `misc`. The BibTeX and BibLaTeX names of a type, e.g. `techreport` and `report`, count as the same.
- Case, punctuation and braces of titles are ignored. Authors are compared by their last names; the entry may end the list with `and others`.
- If you import several references at once, only the new ones are sent.
- If JabRef cannot be asked, everything is imported.

This requires JabRef 6.0 or later with its HTTP server enabled, and a library that has been saved to a file. You can turn it off in the options of the extension. It does not apply to PDF files and to websites that are imported as a simple reference.

### SBC Online Library

Papers of the [SBC Online Library](https://sol.sbc.org.br/) (SOL) are read directly from the page of the article, for both journals and conference proceedings.
The abstract is imported in the language of the paper, along with all of its keywords.

### Import software from GitHub

On the page of a [GitHub](https://github.com/) repository, the software itself is imported:

```bibtex
@misc{software:pytest-xflaky,
  howpublished = software,
  title        = {pytest-xflaky},
  author       = {Ariede, Caio},
  month        = sep,
  year         = {2024},
  abstract     = {...},
  url          = {https://github.com/Tesorio/pytest-xflaky},
  urldate      = {2027-01-01},
}
```

- The authors are the contributors: first the author of the first commit, then the others by their number of commits. Bots are left out. If there are more than three, only the first three are listed, followed by `and others`.
- `month` and `year` are those of the first commit.
- `abstract` is the text of the section "About" without emojis, and `keywords` are the topics of the repository.
- `howpublished` refers to a BibTeX string, which your library can define: `@string{software = "Software"}`. It is added to software from other websites, too. In BibLaTeX, the entry has the type `software` instead.

GitHub limits requests to 60 per hour, of which an import needs at least 3. Once the limit is exceeded, entries have neither authors nor a date. The same applies to private repositories.

### Link articles to journal entries

If your current JabRef library contains an entry for the journal of an imported article, the article refers to it with `crossref` and omits the fields it inherits (`journal`, `issn`, `publisher`, `address`).
For example, articles of the _ACM Transactions on Computing Education_ are linked to this entry:

```bibtex
@journal{journal:acm:toce,
  journal   = {ACM Transactions on Computing Education},
  publisher = {Association for Computing Machinery},
  address   = {New York, NY, USA},
  issn      = {1946-6226},
}
```

- The entry has the type `journal`, or `misc` without an `author`, and a `journal` or `journaltitle`.
- It matches if its `issn` or `e-issn` contains an ISSN of the article. Otherwise, the name of the journal and, if known for the article, the publisher have to match.
- Names also match if they are abbreviated or lack the publisher in front: `ACM Trans. Comput. Educ.` is the same as `Transactions on Computing Education` published by ACM.
- The name is also compared with the field `journal-en`, which can hold the English name of the journal.
- If several entries match equally well, the article is not linked.
- `issn`, `publisher` and `address` are only omitted if the journal entry provides them.
- If there is no match, or more than one, the article is imported with all its fields.

This requires JabRef 6.0 or later with its HTTP server enabled. You can turn it off in the options of the extension.
Note that some classic BibTeX styles (e.g. `abbrv`) print articles with a `crossref` differently: they cite the journal entry and omit volume, number and year.

### Link conference papers to proceedings

In the same way, conference papers (`inproceedings`) refer to the entry of the type `proceedings` in your current library that contains them.
For example, papers with the booktitle _2nd International Conference on AI Foundation Models and Software Engineering (Forge 2025)_ are linked to this entry:

```bibtex
@proceedings{forge:2025,
  title     = {International Conference on AI Foundation Models and Software Engineering},
  booktitle = {International Conference on AI Foundation Models and Software Engineering},
  year      = {2025},
}
```

- The `booktitle` of the proceedings and `booktitle-en`, which can hold the English one, are compared first. If there is no match, their `title` and `year` have to match.
- What precedes the name of the conference is optional: "Proceedings of the", the year, the edition and organizers such as ACM or IEEE. So is the acronym at the end. If both names contain them, they must not contradict each other.
- The year has to be the same (in `year`, `date` or, if both are missing, in the name), unless the `booktitle` is identical and names an edition or year.
- Companion volumes and workshops are distinguished from the main proceedings. Numbered volumes such as "V. 1" and "V. 2" are linked to an entry for that volume or, if there is none, to an entry that names no volume.
- `address`, `year`, `month` (`location` and `date` in BibLaTeX), `isbn`, `issn` and `series` are always omitted. Thus, the proceedings should have a `year`. `booktitle`, `publisher`, `editor` and `volume` are only omitted if the proceedings provide them.
- If the `booktitle` ends with the number of the volume, the paper gets it as `volume`, e.g. `volume = {1}` for "V. 1", unless the proceedings provide the same `volume`.
- BibTeX does not use the `title` of the proceedings as `booktitle`. Thus, the paper keeps its `booktitle` unless the proceedings have one, too. BibLaTeX does not need it.
- If there is no match, or more than one, the paper is imported with all its fields.

The option to turn off links to journal entries applies here, too.

### Citation keys

The citation key is generated from the names of the authors and the year:

| Authors       | Citation key                                         | Example                         |
| ------------- | ---------------------------------------------------- | ------------------------------- |
| One           | `FirstName.LastName:Year`                            | `Ada.Lovelace:2026`             |
| Two           | `FirstName.LastName-FirstName.LastName:Year`         | `Ada.Lovelace-Alan.Turing:2026` |
| More than two | `FirstName.LastName-etal:Year` with the first author | `Ada.Lovelace-etal:2026`        |

The key of software is `software:` followed by its name, e.g. `software:pytest-xflaky`.

Only the first given name is used. Accents, spaces and punctuation are removed from names.
If several entries imported together would get the same key, a letter is appended.
The key is not compared with the entries that are already in your library.

### Braces in titles

Acronyms and proper names in titles are exported in braces, e.g. `{HTML}` and `{Java}`, so that BibTeX styles keep their capitals.
You can edit the list of proper names in the options of the extension.

### URLs of publications with a DOI

If an imported entry has a DOI, `url` and `urldate` are omitted, because the DOI already links to the publication.

### Short titles

`shorttitle` is only exported if the website provides a short title. It is not derived from the title.

### Copyright

Copyright statements and licenses of websites are not exported, i.e. entries have no `copyright` (BibTeX) or `rights` (BibLaTeX) field.

### Keywords

`keywords` contains the keywords that the website provides for the publication.
If the importer of the website does not find any, the extension looks for them in the metadata of the page and in sections such as "Keywords" or "Author Tags".
Publications without keywords on their page have no `keywords` field.

### Month of papers at Wiley

Wiley Online Library often provides only the year of a paper. The extension then takes `month` from the date of the journal's issue, which the page shows below the volume and issue.

- An issue for several months, e.g. "January/February 2025", gets the first one.
- There is no `month` if the page shows none, e.g. for issues such as "Spring 2025" or papers that are not in an issue yet.

### Papers with a number instead of pages

Some journals and proceedings number their papers instead of their pages, and websites then provide that number as the page, e.g. `pages = {3}`.
For such papers, the number is completed with the pages of the paper: paper 3 with 20 pages gets `pages = {3:1--20}`.

- The length is taken from the website if it provides the number of pages, and from the PDF otherwise. The PDF is downloaded for this even if "Save PDF files" is off. It is then not saved.
- If the length cannot be determined, e.g. because you have no access to the PDF, `pages` keeps the number.
- The same applies to papers with a single page, as their number may be an actual page.
- Papers with a page range, and chapters of books, are not changed.
- If a website only provides the first page of a paper, it cannot be told apart from a paper number.

Articles of ScienceDirect without `number` are an exception: the article number is exported as `number`, and the pages without it, e.g. `number = {112255}` and `pages = {1--17}`.
If their length cannot be determined, they have no `pages`.

### Citation counts

If you choose a source for "Retrieve citation counts" in the options of the extension, imported papers get the field `citationcount`, which JabRef 6.0 or later also uses for its own citation counts.

- [Crossref](https://www.crossref.org/) only counts citations from works registered there.
- [OpenAlex](https://openalex.org/) combines several sources, and also covers DOIs that are not registered with Crossref, e.g. those of arXiv preprints.
- The numbers of the two sources differ, and are usually lower than those of Google Scholar.
- Papers without a DOI, or with a DOI that the source does not know, get no `citationcount`.
- If the source cannot be reached, the papers are imported without it.
- The extension sends the DOIs of the imported papers to the source. This is why the option is off by default.

### PDF files

After JabRef has received an entry, the extension downloads the PDF of the publication and asks you where to save it.
The entry does not refer to the PDF, i.e. it has no `file` field.

- The suggested file name is the title of the publication, without characters that are not allowed in file names.
- If you cancel, the entry stays in JabRef and no PDF is saved. If you import several references at once, you are asked for each PDF until you cancel.
- If the PDF cannot be downloaded, e.g. because you have no access to it, the popup tells you why and links to it.
- No PDF is saved if JabRef did not receive the entry or already contained it.

You can turn this off with "Save PDF files" in the options of the extension.
Snapshots of web pages have their own option, which is off by default. If you turn it on, they are still exported in `file`.

## About this Add-On

Internally, this browser extension uses the magic of Zotero's site translators.
Thus most of the credit has to go to the Zotero development team and to the many authors of the [site translators collection](https://github.com/zotero/translators).
Note that this browser extension does not make any changes to the Zotero database and thus both plug-ins coexist happily with each other.
