"""
Generate test documents for Algorithm 1 and Algorithm 2 test execution.
"""
import os
import fitz # PyMuPDF
from docx import Document

os.makedirs("test_fixtures", exist_ok=True)

# 1. Small PDF (Class 10 Science - Unit 1: Chemical Reactions)
doc1 = fitz.open()
page1 = doc1.new_page()
content1 = """Class 10 Science Syllabus - Unit 1
Chemical Reactions and Equations

Topic 1: Types of Chemical Reactions
Chemical reactions involve the breaking and making of bonds between atoms to produce new substances.
A combination reaction occurs when two or more substances combine to form a single product. For example, burning of coal.
A decomposition reaction is when a single reactant breaks down to give simpler products. Ferrous sulphate crystals lose water when heated.
Displacement reactions occur when a more reactive element displaces a less reactive element from its compound. Iron displaces copper from copper sulphate solution.
Double displacement reactions involve an exchange of ions between the reactants. Precipitation of barium sulphate occurs upon mixing sodium sulphate and barium chloride.
Oxidation is the gain of oxygen or loss of hydrogen. Reduction is the loss of oxygen or gain of hydrogen. Corrosion and rancidity are everyday oxidation effects.
"""
page1.insert_text((50, 50), content1, fontsize=11)
doc1.save("test_fixtures/small_syllabus.pdf")
doc1.close()
print("Created small_syllabus.pdf")

# 2. Multi-page PDF (Class 10 Science - Units 1 to 3, 4 pages)
doc2 = fitz.open()
pages_data = [
    """Class 10 Science Comprehensive Curriculum
Unit 1: Chemical Substances - Nature and Behaviour
Topic 1.1: Acids, Bases, and Salts
Acids turn blue litmus red and produce hydrogen ions in aqueous solution. Strong acids like hydrochloric acid dissociate completely.
Bases turn red litmus blue and produce hydroxide ions. Universal indicator measures pH on a scale from 0 to 14.
Neutralization reactions occur between acids and bases producing salt and water. Common salt sodium chloride is a critical chemical raw material.
Bleaching powder is produced by action of chlorine on dry slaked lime. Baking soda is sodium hydrogen carbonate used for cooking and antacids.
Plaster of Paris is calcium sulphate hemihydrate obtained by heating gypsum at 373 K.
""",
    """Unit 2: Metals and Non-Metals
Topic 2.1: Physical and Chemical Properties
Metals are lustrous, malleable, ductile, sonorous, and good conductors of heat and electricity. Non-metals show diverse properties.
Metals react with oxygen to form basic oxides. Amphoteric oxides like aluminium oxide react with both acids and bases.
The reactivity series arranges metals in decreasing order of reactivity: K, Na, Ca, Mg, Al, Zn, Fe, Pb, H, Cu, Hg, Ag, Au.
Ionic compounds possess high melting and boiling points, are brittle, and conduct electricity in aqueous or molten states.
Metals low in reactivity series are extracted by heating alone. Middle metals require reduction using carbon or displacement.
""",
    """Unit 3: Life Processes and Biological Systems
Topic 3.1: Nutrition and Respiration
Autotrophic nutrition in green plants utilizes carbon dioxide, water, and sunlight through photosynthesis.
Heterotrophic nutrition involves ingestion of complex substances broken down by specific biological catalysts called enzymes.
Cellular respiration breaks down glucose into pyruvate in the cytoplasm, yielding ATP in aerobic or anaerobic pathways.
Human respiratory system incorporates alveoli surrounded by blood capillaries facilitating gaseous exchange.
Hemoglobin carries oxygen efficiently throughout mammalian tissues with high metabolic demands.
""",
    """Topic 3.2: Transportation and Excretion
Human circulatory system features a four-chambered heart separating oxygenated and deoxygenated blood streams.
Arteries distribute blood under high pressure from the heart to organs, while veins contain valves to prevent backflow.
Xylem vessels transport water and dissolved minerals from roots via transpiration pull. Phloem translocates sucrose bidirectionally.
Human excretory system comprises paired kidneys, ureters, urinary bladder, and urethra.
Nephrons are functional filtration units removing nitrogenous urea and uric acid while selectively reabsorbing glucose, amino acids, and water.
"""
]

for p_text in pages_data:
    p = doc2.new_page()
    p.insert_text((50, 50), p_text, fontsize=11)

doc2.save("test_fixtures/large_syllabus.pdf")
doc2.close()
print("Created large_syllabus.pdf (4 pages)")

# 3. DOCX document
doc3 = Document()
doc3.add_heading("Class 10 Physics Syllabus", level=1)
doc3.add_heading("Unit 1: Light - Reflection and Refraction", level=2)
doc3.add_paragraph("Topic 1: Spherical Mirrors and Image Formation")
doc3.add_paragraph(
    "Concave mirrors converge light rays towards the principal focus and form real, inverted images for object positions beyond the focus. "
    "Convex mirrors always form virtual, erect, and diminished images, providing a wide field of view in automobile rear-view mirrors. "
    "The mirror formula relates focal length f, image distance v, and object distance u: 1/f = 1/v + 1/u. "
    "Magnification is defined as the ratio of height of image to height of object."
)
doc3.add_heading("Unit 2: Electricity and Circuits", level=2)
doc3.add_paragraph("Topic 2: Ohm's Law and Resistance")
doc3.add_paragraph(
    "Electric current is the rate of flow of electric charges measured in amperes. Potential difference across a conductor is measured in volts. "
    "Ohm's law states that potential difference V is directly proportional to current I, given by V = IR where R is resistance. "
    "Factors affecting resistance include length, cross-sectional area, and resistivity of the material. "
    "Joule's law of heating explains electric power dissipation: H = I^2 * R * t."
)
doc3.save("test_fixtures/syllabus.docx")
print("Created syllabus.docx")

# 4. Scanned/image-like PDF (page with an image containing text to test OCR fallback reporting)
doc4 = fitz.open()
p_scan = doc4.new_page()
# Insert a blank or shape with little/no native text so PyMuPDF detects it as image page (<50 chars)
p_scan.draw_rect(fitz.Rect(50, 50, 500, 700), color=(0.8, 0.8, 0.8), fill=(0.95, 0.95, 0.95))
p_scan.insert_text((100, 100), "Scanned", fontsize=8) # Only 7 chars -> triggers image page detection
doc4.save("test_fixtures/scanned_page.pdf")
doc4.close()
print("Created scanned_page.pdf")

