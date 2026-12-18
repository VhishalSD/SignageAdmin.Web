using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text.Json;
using SignageApp.Models;

namespace SignageApp.Services;

public class SlideService
{
    private readonly string filePath;
    private List<Slide> slides;
    private List<Slide> committed;
    private byte[]? lastHash;

    public SlideService(StoragePaths storagePaths)
    {
        filePath = storagePaths.SlidesPath;
        slides = LoadSlides();
        committed = slides.Select(CloneSlide).ToList();
    }

    [MethodImpl(MethodImplOptions.Synchronized)]
    public List<Slide> GetSlides()
    {
        return slides
            .OrderBy(slide => slide.Volgorde)
            .Select(CloneSlide)
            .ToList();
    }

    [MethodImpl(MethodImplOptions.Synchronized)]
    public Slide? GetSlideById(int id)
    {
        Slide? slide = slides.FirstOrDefault(s => s.Id == id);
        return slide == null ? null : CloneSlide(slide);
    }

    [MethodImpl(MethodImplOptions.Synchronized)]
    public void AddSlide(Slide slide)
    {
        Slide slideToAdd = CloneSlide(slide);

        if (slides.Any(existingSlide => existingSlide.Id == slideToAdd.Id))
        {
            slideToAdd.Id = GetNextId();
        }

        slides.Add(slideToAdd);
        NormalizeOrder();
        SaveSlides();
    }

    [MethodImpl(MethodImplOptions.Synchronized)]
    public bool UpdateSlide(Slide updatedSlide)
    {
        int index = slides.FindIndex(slide => slide.Id == updatedSlide.Id);

        if (index == -1)
        {
            return false;
        }

        slides[index] = CloneSlide(updatedSlide);
        NormalizeOrder();
        SaveSlides();
        return true;
    }

    [MethodImpl(MethodImplOptions.Synchronized)]
    public bool RemoveSlideById(int id)
    {
        Slide? slideToRemove = slides.FirstOrDefault(slide => slide.Id == id);

        if (slideToRemove == null)
        {
            return false;
        }

        slides.Remove(slideToRemove);
        NormalizeOrder();
        SaveSlides();
        return true;
    }

    [MethodImpl(MethodImplOptions.Synchronized)]
    public bool ReorderSlides(List<Slide> reorderedSlides)
    {
        if (reorderedSlides.Count != slides.Count)
        {
            return false;
        }

        List<int> currentIds = slides
            .Select(slide => slide.Id)
            .OrderBy(id => id)
            .ToList();

        List<int> reorderedIds = reorderedSlides
            .Select(slide => slide.Id)
            .OrderBy(id => id)
            .ToList();

        if (!currentIds.SequenceEqual(reorderedIds))
        {
            return false;
        }

        slides = reorderedSlides
            .Select(CloneSlide)
            .ToList();

        NormalizeOrder();
        SaveSlides();
        return true;
    }

    [MethodImpl(MethodImplOptions.Synchronized)]
    public int GetNextId()
    {
        if (slides.Count == 0)
        {
            return 1;
        }

        return slides.Max(slide => slide.Id) + 1;
    }

    private List<Slide> LoadSlides()
    {
        try
        {
            var bytes = File.ReadAllBytes(filePath);
            lastHash = SHA256.HashData(bytes);
            using var reader = new StreamReader(new MemoryStream(bytes));
            string json = reader.ReadToEnd();
            List<Slide>? loadedSlides = JsonSerializer.Deserialize<List<Slide>>(json);

            if (loadedSlides == null || loadedSlides.Any(slide => slide == null))
            {
                throw new JsonException("Het bestand moet een JSON-array met slides bevatten.");
            }

            return loadedSlides
                .OrderBy(slide => slide.Volgorde)
                .ToList();
        }
        catch (FileNotFoundException)
        {
            List<Slide> defaultSlides = CreateDefaultSlides();
            Persist(defaultSlides);
            return defaultSlides;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
        {
            throw new InvalidDataException(
                $"Kan slides niet laden uit '{filePath}': de opslag is onleesbaar of bevat geen geldige slidelijst. Het bestaande bestand is niet gewijzigd.",
                exception);
        }
    }

    private void SaveSlides()
    {
        try
        {
            Persist(slides);
            committed = slides.Select(CloneSlide).ToList();
        }
        catch
        {
            slides = committed.Select(CloneSlide).ToList();
            throw;
        }
    }

    private void Persist(List<Slide> values)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(values.OrderBy(s => s.Volgorde),
            new JsonSerializerOptions { WriteIndented = true });
        AtomicSlides.Write(filePath, bytes, lastHash);
        lastHash = SHA256.HashData(bytes);
    }

    private void NormalizeOrder()
    {
        slides = slides
            .OrderBy(slide => slide.Volgorde)
            .ThenBy(slide => slide.Id)
            .ToList();

        for (int i = 0; i < slides.Count; i++)
        {
            slides[i].Volgorde = i + 1;
        }
    }

    private Slide CloneSlide(Slide slide)
    {
        return new Slide
        {
            Id = slide.Id,
            Type = slide.Type,
            Bedrijf = slide.Bedrijf,
            Status = slide.Status,
            Titel = slide.Titel,
            Plaats = slide.Plaats,
            Prijs = slide.Prijs,
            EnergieLabel = slide.EnergieLabel,
            Afbeelding = slide.Afbeelding,
            Extra = slide.Extra,
            IsActief = slide.IsActief,
            Volgorde = slide.Volgorde,
            DurationSeconds = slide.DurationSeconds
        };
    }

    private List<Slide> CreateDefaultSlides()
    {
        return new List<Slide>
        {
            new Slide
            {
                Id = 1,
                Type = "pand",
                Bedrijf = "Reliplan",
                Status = "Te koop",
                Titel = "Kerklaan 12",
                Plaats = "Rotterdam",
                Prijs = "€ 425.000 k.k.",
                EnergieLabel = "",
                Afbeelding = "https://placehold.co/1080x1350?text=Reliplan+Pand",
                Extra = "Mooie kantoorruimte op zichtlocatie",
                IsActief = true,
                Volgorde = 1,
                DurationSeconds = 10
            },
            new Slide
            {
                Id = 2,
                Type = "pand",
                Bedrijf = "Vastgoed Experts",
                Status = "Verkocht",
                Titel = "Dorpsstraat 5",
                Plaats = "Nieuwerkerk aan den IJssel",
                Prijs = "€ 389.000 k.k.",
                EnergieLabel = "B",
                Afbeelding = "https://placehold.co/1080x1350?text=Vastgoed+Experts+Pand",
                Extra = "",
                IsActief = true,
                Volgorde = 2,
                DurationSeconds = 10
            },
            new Slide
            {
                Id = 3,
                Type = "hypotheek",
                Bedrijf = "De Financiële Experts",
                Status = "",
                Titel = "",
                Plaats = "",
                Prijs = "",
                EnergieLabel = "",
                Afbeelding = "",
                Extra = "Actuele hypotheekrentes",
                IsActief = true,
                Volgorde = 3,
                DurationSeconds = 18
            }
        };
    }
}