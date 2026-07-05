# UML and real-time notation standards reference

This reference explains the standards basis for the Architecture editor notation. It can be shared with reviewers, customers, and assessors when discussing why a shape is recognizable and what semantic claim it makes.

## Conformance statement

AsasBits Studio uses notation compatible with UML 2.5.1 for UML model elements and UML's profile/stereotype extension mechanism for domain-specific concepts. The `process`, `thread`, and `task` entities are not presented as core UML metaclasses. They are visibly qualified AADL or AUTOSAR concepts rendered as stereotyped active classifiers. The `executable` entity is a specialization of a UML Artifact.

This is a notation and semantic-alignment claim, not a claim that AsasBits Studio is an OMG-certified UML interchange implementation or that a diagram establishes compliance with an automotive or avionics standard.

Native architecture verification evaluates AsasBits model consistency, directed graph reachability, traceability, and explicitly authored constraint assertions. These checks are deterministic engineering checks over the current project model. They are not an implementation of the complete UML/OCL semantics, temporal model checking, formal proof, certification, or standards conformity assessment.

## Notation traceability

| AsasBits notation | Standards basis | Why the shape is appropriate |
| --- | --- | --- |
| Class and data type compartments | OMG UML 2.5.1, Classes | The standard classifier rectangle and compartments are used for names, attributes, and operations. |
| Component | OMG UML 2.5.1, Components | The standard component classifier rectangle and component icon are used. |
| Port | OMG UML 2.5.1, Structured Classifiers | A port is shown as a small square on a classifier boundary. |
| Provided/required interface | OMG UML 2.5.1, Components | Ball-and-socket notation is used directly on the connector. |
| Package | OMG UML 2.5.1, Packages | The standard tabbed package outline is used. |
| Deployment node | OMG UML 2.5.1, Deployments | The standard three-dimensional node outline is used. |
| Artifact | OMG UML 2.5.1, Deployments | The standard folded-corner artifact outline is used. |
| Executable software | OMG UML 2.5.1 Artifact plus stereotype extension | A folded-corner Artifact marked `executable` identifies a deployable binary without inventing a conflicting UML shape. |
| Process | SAE AS5506D AADL process plus UML active classifier presentation | The AADL label supplies the protected-address-space semantics; active-class side bars make runtime autonomy recognizable in a UML diagram. |
| Thread | SAE AS5506D AADL thread and OMG MARTE schedulable-resource concepts | The AADL label supplies schedulable execution semantics; active-class side bars distinguish it from passive structure. |
| Task | AUTOSAR Classic Platform OS/RTE plus UML active classifier presentation | The AUTOSAR label identifies an OS scheduling context rather than a generic UML Activity. |
| Component constraint | OMG UML 2.5.1 Constraints | A constraint is stored as a semantic property of its governed component, not as a separate shape; an optional AsasBits assertion expression makes a defined subset executable. |

## Normative and industry references

1. **Object Management Group, Unified Modeling Language 2.5.1**, formal/2017-12-05. Use the sections named Classes, Structured Classifiers, Components, Packages, Deployments, and Profiles for the corresponding metamodel and notation rules. The OMG page provides the normative PDF and machine-readable UML metamodel: [OMG UML 2.5.1](https://www.omg.org/spec/UML/2.5.1).
2. **Object Management Group, UML Profile for MARTE**. MARTE applies UML profiles to modelling and analysis of real-time and embedded systems, including schedulable resources. It supports the use of explicitly stereotyped UML classifiers for real-time execution concepts: [OMG MARTE specification](https://www.omg.org/spec/MARTE/1.2).
3. **SAE International, AS5506D, Architecture Analysis & Design Language (AADL)**, revised 22 April 2022, DOI `10.4271/AS5506D`. AADL defines process and thread component categories for performance-critical embedded real-time systems and is widely used in avionics and other high-integrity domains: [SAE AS5506D](https://saemobilus.sae.org/standards/as5506d-architecture-analysis-design-language-aadl).
4. **AUTOSAR Classic Platform, Specification of Operating System, R24-11**, Document ID 034. This is the primary reference for AUTOSAR OS Task execution and scheduling semantics: [AUTOSAR OS R24-11](https://www.autosar.org/fileadmin/standards/R24-11/CP/AUTOSAR_CP_SWS_OS.pdf).
5. **AUTOSAR Classic Platform, Specification of RTE Software, R21-11**, Document ID 084. This specifies Runnable Entities and their mapping to OS tasks, making clear that a task is an execution context rather than a synonym for a software function or UML Activity: [AUTOSAR RTE R21-11](https://www.autosar.org/fileadmin/standards/R21-11/CP/AUTOSAR_SWS_RTE.pdf).

## Recommended reviewer wording

> The diagram uses OMG UML 2.5.1 notation for components, ports, interfaces, nodes, and artifacts. Real-time execution entities are represented through UML's standard stereotype/profile extension approach: process and thread semantics are identified as SAE AADL, while task semantics are identified as AUTOSAR. The profile labels prevent domain-specific elements from being mistaken for core UML metaclasses.

For a formal review, record the selected language/profile version in the project baseline and verify each element's properties against the applicable standard. Shape recognition alone does not establish semantic or process compliance.
